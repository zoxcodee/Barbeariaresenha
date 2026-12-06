-- Financeiro: corrige entradas/saídas que somem da tela e dos logs. Rode POR ÚLTIMO (depois da v2 dos logs). Pode rodar de novo.
--
-- O que estava errado:
--  1) A lista de cortes do barbeiro cortava em 2000 linhas e a do dono em 1000, sem ordem estável: o que passava disso sumia
--     da tela e dos totais. Agora vem tudo, em ordem fixa.
--  2) "Remover" do barbeiro dizia "Removido." mesmo quando nada era removido (e-mail diferente do que lançou). Agora avisa o erro.
--  3) O log atribuía a REMOÇÃO/ALTERAÇÃO feita no SQL Editor ao e-mail do barbeiro que criou o corte. Agora o autor vem de quem
--     realmente executou (barbeiro pelo e-mail, dono pelo login, ou "SQL Editor / sistema").
--  4) O Discord falha em silêncio (webhook apagado, limite de envio). Agora o histórico fica no banco e aparece na aba
--     "Histórico" do painel do dono; veja também log_falhas() e lancamentos_sumidos() abaixo.
--  5) A data máxima do barbeiro usava o dia em UTC; agora usa o horário de Brasília.

do $$
begin
  if to_regprocedure('public.trg_auditoria()') is null or to_regprocedure('public._log_embed(text,text,text,integer,jsonb)') is null then
    raise exception 'Rode antes 20261205000000_logs_discord_v2.sql e depois este arquivo.';
  end if;
end $$;

-- ---------- 1) Lista do barbeiro: sem teto, ordem estável, com created_at ----------
drop function if exists public.barber_list_cortes(text);
create function public.barber_list_cortes(p_email text)
returns table(id uuid, kind text, barber_id text, entry_date date, description text, amount numeric, created_by uuid, mine boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public._barber_by_email(p_email) is null then raise exception 'E-mail não cadastrado como barbeiro.'; end if;
  return query select l.id, l.kind, l.barber_id, l.entry_date, l.description, l.amount, l.created_by,
    coalesce(lower(l.created_email) = lower(trim(p_email)), false), l.created_at
    from public.lancamentos l where l.kind = 'corte'
    order by l.entry_date desc, l.created_at desc, l.id;
end $$;
revoke all on function public.barber_list_cortes(text) from public;
grant execute on function public.barber_list_cortes(text) to anon, authenticated;

-- ---------- 2) Lançar e remover corte (com autor registrado e erro claro) ----------
create or replace function public.barber_add_corte(p_email text, p_barber_id text, p_date date, p_desc text, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public._barber_by_email(p_email) is null then raise exception 'E-mail não cadastrado como barbeiro.'; end if;
  if not exists (select 1 from public.barbers b where b.id = p_barber_id and b.active) then raise exception 'Barbeiro inválido.'; end if;
  if p_date is null or p_date > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'Escolha uma data de hoje ou anterior.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if btrim(coalesce(p_desc, '')) = '' then raise exception 'Diga o que foi feito.'; end if;
  perform set_config('app.ator', lower(trim(p_email)), true);
  insert into public.lancamentos (kind, barber_id, entry_date, description, amount, created_by, created_email)
  values ('corte', p_barber_id, p_date, btrim(p_desc), p_amount, null, lower(trim(p_email)));
end $$;

create or replace function public.barber_del_corte(p_email text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if public._barber_by_email(p_email) is null then raise exception 'E-mail não cadastrado como barbeiro.'; end if;
  perform set_config('app.ator', lower(trim(p_email)), true);
  delete from public.lancamentos where id = p_id and kind = 'corte' and lower(created_email) = lower(trim(p_email));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Não foi possível remover: esse corte não foi lançado por este e-mail (ou já foi removido).'; end if;
end $$;

revoke all on function public.barber_add_corte(text,text,date,text,numeric), public.barber_del_corte(text,uuid) from public;
grant execute on function public.barber_add_corte(text,text,date,text,numeric), public.barber_del_corte(text,uuid) to anon, authenticated;

-- ---------- 3) Autor correto no log do Discord e na auditoria ----------
create or replace function public.trg_log_lancamentos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.lancamentos%rowtype;
  v_corte boolean; v_barb text; v_quem text; v_tit text; v_cor integer; v_c jsonb; v_mes numeric;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return new; end if;
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  v_corte := r.kind = 'corte';
  v_barb := public._log_barbeiro(r.barber_id);
  v_quem := coalesce(nullif(current_setting('app.ator', true), ''),
                     case when (select auth.uid()) is not null then public._log_quem() else 'SQL Editor / sistema' end);

  if tg_op = 'UPDATE' then
    v_c := jsonb_build_array(public._log_f('💰 Valor', public._log_chg(public._log_brl(old.amount), public._log_brl(new.amount))));
    if v_corte then
      v_c := v_c || jsonb_build_array(public._log_f('💈 Barbeiro', public._log_chg(public._log_barbeiro(old.barber_id), v_barb)));
    end if;
    v_c := v_c || jsonb_build_array(
      public._log_f('📅 Data', public._log_chg(public._log_data(old.entry_date), public._log_data(new.entry_date))),
      public._log_f(case when v_corte then '✂️ Serviço' else '📝 Descrição' end, public._log_chg(old.description, new.description), false));
  else
    v_c := jsonb_build_array(public._log_f('💰 Valor', public._log_brl(r.amount)));
    if v_corte then v_c := v_c || jsonb_build_array(public._log_f('💈 Barbeiro', v_barb)); end if;
    v_c := v_c || jsonb_build_array(
      public._log_f('📅 Data', public._log_data(r.entry_date)),
      public._log_f(case when v_corte then '✂️ Serviço' else '📝 Descrição' end, r.description, false));
  end if;
  v_c := v_c || jsonb_build_array(public._log_f('👤 Por', v_quem));

  if v_corte then
    v_c := v_c || jsonb_build_array(public._log_f('📊 Barbeiro neste dia', public._log_dia_barbeiro(r.barber_id, r.entry_date)));
  else
    select coalesce(sum(amount), 0) into v_mes from public.lancamentos
      where kind = 'saida'
        and entry_date >= date_trunc('month', r.entry_date)::date
        and entry_date < (date_trunc('month', r.entry_date) + interval '1 month')::date;
    v_c := v_c || jsonb_build_array(public._log_f('📉 Saídas do mês', public._log_brl(v_mes)));
  end if;

  if tg_op = 'INSERT' then
    v_tit := case when v_corte then '✂️ Novo corte lançado' else '💸 Nova saída registrada' end;
    v_cor := case when v_corte then 5763719 else 15548997 end;
  elsif tg_op = 'UPDATE' then
    v_tit := case when v_corte then '✏️ Corte alterado' else '✏️ Saída alterada' end;
    v_cor := 3447003;
  else
    v_tit := case when v_corte then '🗑️ Corte removido' else '🗑️ Saída removida' end;
    v_cor := 15105570;
  end if;

  perform public._log_embed('Financeiro', v_tit,
    '**' || public._log_brl(r.amount) || '** · ' || r.description, v_cor, v_c);
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  perform public._log_erro('trg_log_lancamentos', tg_op, tg_table_name, sqlerrm);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.trg_auditoria()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb; v_quem text;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return new; end if;
  v := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_quem := coalesce(nullif(current_setting('app.ator', true), ''),
                     case when (select auth.uid()) is not null then public._log_quem() else 'SQL Editor / sistema' end);
  insert into public.auditoria (tabela, operacao, quem, antes, depois)
  values (tg_table_name, tg_op, v_quem,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  perform public._log_erro('trg_auditoria', tg_op, tg_table_name, sqlerrm);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.trg_log_lancamentos(), public.trg_auditoria() from public, anon, authenticated;

-- Garante os dois gatilhos no financeiro (auditoria no banco + aviso no Discord)
do $$
begin
  if to_regclass('public.lancamentos') is not null then
    drop trigger if exists auditoria on public.lancamentos;
    create trigger auditoria after insert or update or delete on public.lancamentos
      for each row execute function public.trg_auditoria();
    drop trigger if exists log_lancamentos on public.lancamentos;
    create trigger log_lancamentos after insert or update or delete on public.lancamentos
      for each row execute function public.trg_log_lancamentos();
  end if;
end $$;

-- ---------- 4) Histórico no painel do dono (lê a auditoria; só administrador) ----------
create or replace function public.admin_historico(p_limite integer default 300)
returns table(id bigint, quando timestamptz, operacao text, quem text, kind text, barber_id text,
              entry_date date, description text, amount numeric, antes_amount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Sem permissão.'; end if;
  return query
    select a.id, a.quando, a.operacao, a.quem,
           coalesce(a.depois, a.antes) ->> 'kind', coalesce(a.depois, a.antes) ->> 'barber_id',
           nullif(coalesce(a.depois, a.antes) ->> 'entry_date', '')::date,
           coalesce(a.depois, a.antes) ->> 'description',
           nullif(coalesce(a.depois, a.antes) ->> 'amount', '')::numeric,
           nullif(a.antes ->> 'amount', '')::numeric
    from public.auditoria a
    where a.tabela = 'lancamentos'
    order by a.quando desc, a.id desc
    limit least(greatest(coalesce(p_limite, 300), 1), 2000);
end $$;
revoke all on function public.admin_historico(integer) from public, anon;
grant execute on function public.admin_historico(integer) to authenticated;

-- ---------- 5) Diagnóstico (rode no SQL Editor) ----------
-- Envios ao Discord que falharam (webhook apagado/errado, limite de envio...). O Supabase guarda só algumas horas.
--   select * from public.log_falhas();
create or replace function public.log_falhas()
returns table(quando timestamptz, status integer, erro text, resposta text)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select r.created, r.status_code, left(coalesce(r.error_msg, ''), 200), left(coalesce(r.content, ''), 200)
    from net._http_response r
    where r.status_code is null or r.status_code >= 300
    order by r.created desc limit 50;
exception when others then
  return;
end $$;

-- Lançamentos que foram criados e hoje não existem mais. "removido_em" vazio = sumiu SEM passar pelo gatilho (investigar).
--   select * from public.lancamentos_sumidos();
create or replace function public.lancamentos_sumidos()
returns table(criado_em timestamptz, tipo text, barbeiro text, valor numeric, descricao text, criado_por text,
              removido_em timestamptz, removido_por text)
language sql stable security definer set search_path = '' as $$
  select i.quando, i.depois ->> 'kind', coalesce(b.name, i.depois ->> 'barber_id'), (i.depois ->> 'amount')::numeric,
         i.depois ->> 'description', i.quem, d.quando, d.quem
  from public.auditoria i
  left join public.barbers b on b.id = i.depois ->> 'barber_id'
  left join lateral (select x.quando, x.quem from public.auditoria x
                     where x.tabela = 'lancamentos' and x.operacao = 'DELETE' and x.antes ->> 'id' = i.depois ->> 'id'
                     order by x.quando desc limit 1) d on true
  where i.tabela = 'lancamentos' and i.operacao = 'INSERT'
    and not exists (select 1 from public.lancamentos l where l.id = (i.depois ->> 'id')::uuid)
  order by i.quando desc;
$$;
revoke all on function public.log_falhas(), public.lancamentos_sumidos() from public, anon, authenticated;

notify pgrst, 'reload schema';
