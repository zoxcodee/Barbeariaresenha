-- Logs no Discord v2: embeds bonitos, uma cor por tipo de evento, registra TUDO e fecha o dia com ranking.
-- Rode DEPOIS de 20261203050000_logs_discord.sql (e depois de todas as outras). Pode rodar de novo.
--
-- O que muda em relação à v1:
--   * Cada log vira um "cartão" com categoria no topo, título, campos organizados, rodapé e horário.
--   * Cada tipo de evento tem sua própria cor (veja a legenda no README ou rode: select public.log_demo();).
--   * Alterações mostram cada campo mudado com "Antes" e "Agora" (valor, nome, descrição, horário, ativo, ordem etc.).
--   * Novos registros: horários da barbearia, horários e bloqueios dos barbeiros, senha alterada,
--     redefinição de senha, e-mail da conta alterado, conta excluída, serviço desativado/reativado.
--   * Entrada de corte mostra quantos cortes o barbeiro já fez no dia; saída mostra o total de saídas do mês.
--   * Fechamento do dia (21h, horário de Brasília): entrou, saiu, saldo, ticket médio, serviço mais pedido,
--     ranking do dia, ranking do mês e acumulado do mês. Também pode ser chamado na mão: select public.resumo_do_dia();
--
-- O webhook continua em public.log_config (trancada). NUNCA escreva o endereço do webhook neste arquivo.
-- Se o Discord falhar, o site continua funcionando normalmente (o log nunca derruba nada).

create extension if not exists pg_net with schema extensions;

-- =====================================================================
-- Ajudantes de formatação
-- =====================================================================

-- R$ 1.234,50
create or replace function public._log_brl(p_valor numeric)
returns text
language sql
immutable
set search_path = ''
as $$ select 'R$ ' || translate(to_char(coalesce(p_valor, 0), 'FM999,999,990.00'), ',.', '.,'); $$;

-- 05/12/2026 (sáb)
create or replace function public._log_data(p_data date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_data is null then '—' else
    to_char(p_data, 'DD/MM/YYYY') || ' (' ||
    (array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from p_data)::int + 1] || ')' end;
$$;

create or replace function public._log_dia_semana(p_dia integer)
returns text
language sql
immutable
set search_path = ''
as $$ select coalesce((array['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'])[p_dia + 1], '?'); $$;

-- slot de 30 min -> "09:30"
create or replace function public._log_slot(p_slot integer)
returns text
language sql
immutable
set search_path = ''
as $$ select lpad((p_slot / 2)::text, 2, '0') || ':' || case when p_slot % 2 = 0 then '00' else '30' end; $$;

-- mostra só o valor atual, ou "Antes / Agora" em duas linhas quando mudou
create or replace function public._log_chg(p_antes text, p_depois text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_antes is not distinct from p_depois then coalesce(p_depois, '—')
              else '**Antes:** ' || left(coalesce(p_antes, '—'), 400) || E'\n**Agora:** ' || left(coalesce(p_depois, '—'), 400) end;
$$;

-- campo de embed (nunca vazio, nunca maior que o limite do Discord)
create or replace function public._log_f(p_nome text, p_valor text, p_inline boolean default true)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'name', left(coalesce(nullif(btrim(p_nome), ''), '·'), 250),
    'value', left(coalesce(nullif(btrim(p_valor), ''), '—'), 1000),
    'inline', coalesce(p_inline, true));
$$;

-- nome amigável das colunas
create or replace function public._log_rot(p_chave text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_chave
    when 'name' then '🏷️ Nome'
    when 'short_name' then '🔤 Nome curto'
    when 'price' then '💰 Valor'
    when 'active' then '🔘 Ativo'
    when 'description' then '📝 Descrição'
    when 'minutes' then '⏱️ Duração (min)'
    when 'specialty' then '✂️ Especialidade'
    when 'email' then '📧 E-mail'
    when 'brand_name' then '🏷️ Marca'
    when 'brand_sub' then '🏷️ Subtítulo da marca'
    when 'shop_name' then '🏪 Nome da barbearia'
    when 'hero_title' then '📰 Título da página'
    when 'hero_lead' then '📰 Texto de apresentação'
    when 'address' then '📍 Endereço'
    when 'whatsapp' then '📱 WhatsApp'
    when 'instagram' then '📸 Instagram'
    when 'is_open' then '🚪 Aberto'
    when 'open_time' then '🕘 Abre'
    when 'close_time' then '🕗 Fecha'
    when 'barber_id' then '💈 Barbeiro'
    when 'sort' then '🔢 Ordem na lista'
    else p_chave end;
$$;

-- valor amigável (R$, sim/não, hora sem segundos)
create or replace function public._log_val(p_chave text, p_valor jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_valor is null or jsonb_typeof(p_valor) = 'null' then '—'
    when p_chave in ('price', 'amount') then public._log_brl((p_valor #>> '{}')::numeric)
    when jsonb_typeof(p_valor) = 'boolean' then case when (p_valor #>> '{}')::boolean then 'sim' else 'não' end
    when p_chave in ('open_time', 'close_time') then left(p_valor #>> '{}', 5)
    when nullif(btrim(p_valor #>> '{}'), '') is null then '—'
    else p_valor #>> '{}' end;
$$;

-- lista de campos alterados entre duas linhas, cada um com Antes e Agora
create or replace function public._log_diff(p_antes jsonb, p_depois jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(public._log_f(
           public._log_rot(k.key),
           public._log_chg(public._log_val(k.key, p_antes -> k.key), public._log_val(k.key, p_depois -> k.key)),
           false)), '[]'::jsonb)
  from jsonb_object_keys(p_depois) as k(key)
  where (p_antes -> k.key) is distinct from (p_depois -> k.key)
    and k.key <> 'id';
$$;

create or replace function public._log_barbeiro(p_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select name from public.barbers where id = p_id), p_id, '—'); $$;

-- "3 cortes · R$ 165,00" do barbeiro naquele dia
create or replace function public._log_dia_barbeiro(p_barber text, p_data date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::text || case when count(*) = 1 then ' corte' else ' cortes' end || ' · ' ||
         public._log_brl(coalesce(sum(amount), 0))
  from public.lancamentos
  where kind = 'corte' and barber_id = p_barber and entry_date = p_data;
$$;

-- =====================================================================
-- Um canal do Discord para cada tipo de log (um webhook por canal)
-- =====================================================================
-- Canais: acessos (login, entrou/saiu dos painéis, negado, administradores) · contas (cadastro, senha, e-mail da conta)
--         produtos (serviços: nome, descrição, valor...) · financeiro (cortes e saídas) · equipe (barbeiros, e-mails,
--         horários, bloqueios) · configuracoes (dados e horário da barbearia) · agenda · fechamento (ranking do dia)
--         geral (o que não tiver canal próprio)
-- Canal sem webhook cadastrado usa o webhook antigo de public.log_config (o "geral"), então nada se perde.
create table if not exists public.log_canais (
  canal text primary key check (canal in ('acessos', 'contas', 'produtos', 'financeiro', 'equipe',
                                          'configuracoes', 'agenda', 'fechamento', 'geral')),
  webhook_url text not null
);
alter table public.log_canais enable row level security;
revoke all on public.log_canais from anon, authenticated;

create or replace function public._log_canal(p_categoria text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_categoria
    when 'Acessos' then 'acessos'
    when 'Contas' then 'contas'
    when 'Serviços' then 'produtos'
    when 'Financeiro' then 'financeiro'
    when 'Equipe' then 'equipe'
    when 'Configurações' then 'configuracoes'
    when 'Agenda' then 'agenda'
    when 'Fechamento do dia' then 'fechamento'
    else 'geral' end;
$$;

-- =====================================================================
-- Montagem e envio do cartão (embed)
-- =====================================================================

create or replace function public._log_embed_json(
  p_categoria text, p_titulo text, p_descricao text, p_cor integer, p_campos jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare v jsonb;
begin
  v := jsonb_build_object(
    'title', left(coalesce(p_titulo, ''), 250),
    'color', coalesce(p_cor, 3447003),
    'timestamp', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'footer', jsonb_build_object('text', 'Barbearia Resenha · Logs'));
  if nullif(btrim(coalesce(p_categoria, '')), '') is not null then
    v := v || jsonb_build_object('author', jsonb_build_object('name', left(upper(p_categoria), 200)));
  end if;
  if nullif(btrim(coalesce(p_descricao, '')), '') is not null then
    v := v || jsonb_build_object('description', left(p_descricao, 3500));
  end if;
  if jsonb_typeof(p_campos) = 'array' and jsonb_array_length(p_campos) > 0 then
    v := v || jsonb_build_object('fields', (select jsonb_agg(x.f) from (
      select f from jsonb_array_elements(p_campos) as f limit 25) as x));
  end if;
  return v;
end $$;

create or replace function public._log_embed(
  p_categoria text, p_titulo text, p_descricao text, p_cor integer, p_campos jsonb default '[]'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_url text;
begin
  select webhook_url into v_url from public.log_canais where canal = public._log_canal(p_categoria);
  if v_url is null or btrim(v_url) = '' then
    select webhook_url into v_url from public.log_config where id = 1;
  end if;
  if v_url is null or btrim(v_url) = '' then return; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'username', 'Barbearia Resenha · Logs',
      'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()),
      'embeds', jsonb_build_array(public._log_embed_json(p_categoria, p_titulo, p_descricao, p_cor, p_campos))),
    headers := jsonb_build_object('Content-Type', 'application/json'));
exception when others then
  perform public._log_erro('_log_embed', null, p_categoria, sqlerrm);
end $$;

-- Compatível com o teste do README: select public._log_discord('titulo', 'texto', 5763719);
create or replace function public._log_discord(p_titulo text, p_texto text, p_cor integer default 3447003)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._log_embed('Log', p_titulo, p_texto, p_cor);
end $$;

revoke all on function
  public._log_brl(numeric), public._log_data(date), public._log_dia_semana(integer), public._log_slot(integer),
  public._log_chg(text, text), public._log_f(text, text, boolean), public._log_rot(text), public._log_val(text, jsonb),
  public._log_diff(jsonb, jsonb), public._log_barbeiro(text), public._log_dia_barbeiro(text, date),
  public._log_embed_json(text, text, text, integer, jsonb), public._log_embed(text, text, text, integer, jsonb),
  public._log_discord(text, text, integer), public._log_canal(text)
  from public, anon, authenticated;

-- =====================================================================
-- Contas: cadastro, e-mail confirmado, login, senha, e-mail, exclusão
-- Cores: cadastro/confirmado = verde · login = ciano · senha/recuperação = amarelo · alteração = azul · exclusão = laranja
-- =====================================================================
create or replace function public.trg_log_auth_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public._log_embed('Contas', '🆕 Novo cadastro', 'Alguém criou uma conta no site.', 5763719, jsonb_build_array(
      public._log_f('📧 E-mail', new.email),
      public._log_f('✅ E-mail confirmado', case when new.email_confirmed_at is null then 'ainda não' else 'sim' end)));
  elsif tg_op = 'UPDATE' then
    if old.email_confirmed_at is null and new.email_confirmed_at is not null then
      perform public._log_embed('Contas', '✅ E-mail confirmado', 'A conta está liberada para entrar.', 5763719, jsonb_build_array(
        public._log_f('📧 E-mail', new.email),
        public._log_f('🔑 Acessos', public._log_papeis(new.email))));
    end if;
    if new.last_sign_in_at is distinct from old.last_sign_in_at then
      perform public._log_embed('Acessos', '🔐 Login realizado', '', 1752220, jsonb_build_array(
        public._log_f('📧 E-mail', new.email),
        public._log_f('🔑 Acessos', public._log_papeis(new.email))));
    end if;
    if new.encrypted_password is distinct from old.encrypted_password
       and public._log_throttle('pwd:' || new.id::text, 60) then
      perform public._log_embed('Contas', '🔑 Senha alterada', 'A senha foi trocada (ela nunca aparece nos logs).', 15965202, jsonb_build_array(
        public._log_f('📧 E-mail', new.email)));
    end if;
    if new.recovery_sent_at is distinct from old.recovery_sent_at and new.recovery_sent_at is not null then
      perform public._log_embed('Contas', '📨 Redefinição de senha pedida', 'Foi enviado um e-mail para criar uma nova senha.', 15965202, jsonb_build_array(
        public._log_f('📧 E-mail', new.email)));
    end if;
    if new.email is distinct from old.email then
      perform public._log_embed('Contas', '✏️ E-mail da conta alterado', '', 3447003, jsonb_build_array(
        public._log_f('📧 E-mail', public._log_chg(old.email, new.email), false)));
    end if;
  elsif tg_op = 'DELETE' then
    perform public._log_embed('Contas', '🗑️ Conta excluída', 'A conta foi apagada do sistema.', 15105570, jsonb_build_array(
      public._log_f('📧 E-mail', old.email),
      public._log_f('👤 Por', public._log_quem())));
    return old;
  end if;
  return new;
exception when others then
  perform public._log_erro('trg_log_auth_users', tg_op, tg_table_name, sqlerrm);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists log_auth_users on auth.users;
create trigger log_auth_users after insert or update or delete on auth.users
  for each row execute function public.trg_log_auth_users();

-- =====================================================================
-- Financeiro: cortes (entradas) e saídas
-- Cores: corte lançado = verde · saída = vermelho · alterado = azul · removido = laranja
-- =====================================================================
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
  v_quem := case when (select auth.uid()) is not null then public._log_quem()
                 else coalesce(nullif(r.created_email, ''), 'sistema') end;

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

-- =====================================================================
-- Serviços, barbeiros, e-mails, administradores, paineldono, configurações, horários e bloqueios
-- Cores: serviço novo = verde · barbeiro novo = roxo · e-mail de barbeiro = rosa · administrador = azul-escuro
--        paineldono = roxo-escuro · dados/horários = cinza-azulado · alterado = azul · removido/desativado = laranja
-- =====================================================================
create or replace function public.trg_log_config()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb; n jsonb; r jsonb; d jsonb;
  v_cat text; v_tit text; v_cor integer; v_c jsonb := '[]'::jsonb; v_desc text := '';
  v_ins boolean := tg_op = 'INSERT'; v_del boolean := tg_op = 'DELETE';
  v_unico boolean;
begin
  if tg_op in ('UPDATE', 'DELETE') then o := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and o = n then return new; end if;
  r := coalesce(n, o);

  d := case when tg_op = 'UPDATE' then public._log_diff(o, n) else '[]'::jsonb end;
  if tg_op = 'UPDATE' and jsonb_array_length(d) = 0 then return new; end if;
  v_unico := jsonb_array_length(d) = 1;

  if tg_table_name = 'services' then
    v_cat := 'Serviços';
    v_c := jsonb_build_array(public._log_f('🧾 Serviço', r ->> 'name', false));
    if tg_op = 'UPDATE' then
      if v_unico and (o ->> 'active')::boolean and not (n ->> 'active')::boolean then
        v_tit := '🗑️ Serviço removido / desativado'; v_cor := 15105570; v_desc := 'Saiu da lista. Se já tinha lançamentos, fica inativo para manter o histórico.';
      elsif v_unico and not (o ->> 'active')::boolean and (n ->> 'active')::boolean then
        v_tit := '▶️ Serviço reativado'; v_cor := 5763719;
      else
        v_tit := '✏️ Serviço alterado'; v_cor := 3447003;
      end if;
      v_c := v_c || d;
    else
      v_tit := case when v_ins then '🧾 Novo serviço criado' else '🗑️ Serviço removido' end;
      v_cor := case when v_ins then 5763719 else 15105570 end;
      v_c := v_c || jsonb_build_array(
        public._log_f('💰 Valor', public._log_brl((r ->> 'price')::numeric)),
        public._log_f('⏱️ Duração', (r ->> 'minutes') || ' min'),
        public._log_f('🔘 Ativo', public._log_val('active', r -> 'active')),
        public._log_f('📝 Descrição', r ->> 'description', false));
    end if;

  elsif tg_table_name = 'barbers' then
    v_cat := 'Equipe';
    v_c := jsonb_build_array(public._log_f('💈 Barbeiro', r ->> 'name', false));
    if tg_op = 'UPDATE' then
      if v_unico and (o ->> 'active')::boolean and not (n ->> 'active')::boolean then
        v_tit := '🗑️ Barbeiro removido / desativado'; v_cor := 15105570; v_desc := 'Saiu da equipe. Se já tinha cortes, fica inativo para manter o histórico.';
      elsif v_unico and not (o ->> 'active')::boolean and (n ->> 'active')::boolean then
        v_tit := '▶️ Barbeiro reativado'; v_cor := 10181046;
      else
        v_tit := '✏️ Barbeiro alterado'; v_cor := 3447003;
      end if;
      v_c := v_c || d;
    else
      v_tit := case when v_ins then '💈 Novo barbeiro adicionado' else '🗑️ Barbeiro removido' end;
      v_cor := case when v_ins then 10181046 else 15105570 end;
      v_c := v_c || jsonb_build_array(
        public._log_f('🔤 Nome curto', r ->> 'short_name'),
        public._log_f('✂️ Especialidade', r ->> 'specialty'),
        public._log_f('🔘 Ativo', public._log_val('active', r -> 'active')));
    end if;

  elsif tg_table_name = 'barber_emails' then
    v_cat := 'Equipe';
    v_c := jsonb_build_array(public._log_f('💈 Barbeiro', public._log_barbeiro(r ->> 'barber_id')));
    if tg_op = 'UPDATE' then
      v_tit := '✏️ E-mail de barbeiro alterado'; v_cor := 3447003;
      v_c := v_c || d;
    else
      v_tit := case when v_ins then '📧 E-mail de barbeiro liberado' else '🗑️ E-mail de barbeiro removido' end;
      v_cor := case when v_ins then 15418782 else 15105570 end;
      v_c := v_c || jsonb_build_array(public._log_f('📧 E-mail de acesso', r ->> 'email'));
      v_desc := case when v_ins then 'Esse e-mail já pode entrar no painel do barbeiro.' else 'Esse e-mail não entra mais no painel do barbeiro.' end;
    end if;

  elsif tg_table_name = 'admin_emails' then
    v_cat := 'Acessos';
    v_tit := case tg_op when 'INSERT' then '🛡️ Administrador adicionado' when 'DELETE' then '🗑️ Administrador removido' else '✏️ Administrador alterado' end;
    v_cor := case tg_op when 'INSERT' then 2123412 when 'DELETE' then 15105570 else 3447003 end;
    v_c := jsonb_build_array(public._log_f('📧 E-mail', r ->> 'email', false));
    v_desc := case tg_op when 'INSERT' then 'Pode abrir o painel financeiro.' when 'DELETE' then 'Perdeu o acesso ao painel financeiro.' else '' end;

  elsif tg_table_name = 'painel_emails' then
    v_cat := 'Acessos';
    v_tit := case tg_op when 'INSERT' then '🔒 Acesso ao paineldono liberado' when 'DELETE' then '🗑️ Acesso ao paineldono removido' else '✏️ Acesso ao paineldono alterado' end;
    v_cor := case tg_op when 'INSERT' then 7419530 when 'DELETE' then 15105570 else 3447003 end;
    v_c := jsonb_build_array(public._log_f('📧 E-mail', r ->> 'email', false));
    v_desc := case tg_op when 'INSERT' then 'Atenção: esse e-mail tem poder total no sistema.' when 'DELETE' then 'Não abre mais o paineldono.' else '' end;

  elsif tg_table_name = 'shop_settings' then
    v_cat := 'Configurações';
    v_tit := '⚙️ Dados da barbearia alterados'; v_cor := 6323595;
    v_c := d;

  elsif tg_table_name = 'business_hours' then
    v_cat := 'Configurações';
    v_tit := '🕒 Horário de funcionamento alterado'; v_cor := 6323595;
    v_c := jsonb_build_array(public._log_f('📅 Dia', public._log_dia_semana((r ->> 'weekday')::int), false)) || d;

  elsif tg_table_name = 'barber_hours' then
    v_cat := 'Equipe';
    v_tit := '🕒 Horário de barbeiro alterado'; v_cor := 6323595;
    v_c := jsonb_build_array(
      public._log_f('💈 Barbeiro', public._log_barbeiro(r ->> 'barber_id')),
      public._log_f('📅 Dia', public._log_dia_semana((r ->> 'weekday')::int))) || d;

  elsif tg_table_name = 'barber_blocks' then
    v_cat := 'Equipe';
    v_tit := case tg_op when 'INSERT' then '🚫 Horário bloqueado' when 'DELETE' then '✅ Bloqueio removido' else '✏️ Bloqueio alterado' end;
    v_cor := case tg_op when 'INSERT' then 15548997 when 'DELETE' then 15105570 else 3447003 end;
    v_c := jsonb_build_array(
      public._log_f('💈 Barbeiro', public._log_barbeiro(r ->> 'barber_id')),
      public._log_f('📅 Data', public._log_data((r ->> 'block_date')::date)),
      public._log_f('🕘 Horário', public._log_slot((r ->> 'start_slot')::int) || ' às ' || public._log_slot((r ->> 'end_slot')::int)),
      public._log_f('📝 Observação', r ->> 'note', false));

  else
    return null;
  end if;

  v_c := v_c || jsonb_build_array(public._log_f('👤 Por', public._log_quem()));
  perform public._log_embed(v_cat, v_tit, v_desc, v_cor, v_c);
  if v_del then return old; end if;
  return new;
exception when others then
  perform public._log_erro('trg_log_config', tg_op, tg_table_name, sqlerrm);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- =====================================================================
-- Agendamentos (se a tabela existir) — cor verde-água
-- =====================================================================
create or replace function public.trg_log_appointments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_barb text; v_serv text; v_quando text;
begin
  select name into v_barb from public.barbers where id = new.barber_id;
  select name into v_serv from public.services where id = new.service_id;
  v_quando := to_char(new.appointment_date, 'DD/MM/YYYY') || ' às ' || to_char(new.starts_at, 'HH24:MI');
  if tg_op = 'INSERT' then
    perform public._log_embed('Agenda', '📅 Novo agendamento', '', 1146986, jsonb_build_array(
      public._log_f('🙋 Cliente', new.customer_name),
      public._log_f('💈 Barbeiro', coalesce(v_barb, new.barber_id)),
      public._log_f('✂️ Serviço', coalesce(v_serv, new.service_id)),
      public._log_f('🕘 Quando', v_quando, false)));
  elsif new.status is distinct from old.status then
    perform public._log_embed('Agenda', '📅 Agendamento: ' || old.status || ' → ' || new.status, '', 3447003, jsonb_build_array(
      public._log_f('🙋 Cliente', new.customer_name),
      public._log_f('💈 Barbeiro', coalesce(v_barb, new.barber_id)),
      public._log_f('🕘 Quando', v_quando, false),
      public._log_f('👤 Por', public._log_quem())));
  end if;
  return new;
exception when others then
  perform public._log_erro('trg_log_appointments', tg_op, tg_table_name, sqlerrm);
  return new;
end $$;

-- =====================================================================
-- Liga os gatilhos nas tabelas que existirem
-- =====================================================================
do $$
declare t text;
begin
  if to_regclass('public.lancamentos') is not null then
    drop trigger if exists log_lancamentos on public.lancamentos;
    create trigger log_lancamentos after insert or update or delete on public.lancamentos
      for each row execute function public.trg_log_lancamentos();
  end if;
  if to_regclass('public.appointments') is not null then
    drop trigger if exists log_appointments on public.appointments;
    create trigger log_appointments after insert or update on public.appointments
      for each row execute function public.trg_log_appointments();
  end if;
  foreach t in array array['services', 'barbers', 'barber_emails', 'admin_emails', 'painel_emails',
                           'shop_settings', 'business_hours', 'barber_hours', 'barber_blocks'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists log_config on public.%I', t);
      execute format('create trigger log_config after insert or update or delete on public.%I
                      for each row execute function public.trg_log_config()', t);
    end if;
  end loop;
end $$;

-- =====================================================================
-- Acessos: barbeiro entrou / tentou entrar, entrada/saída/negado nos painéis
-- Cores: barbeiro entrou = roxo · entrou no painel = verde · saiu = cinza · negado = vermelho-escuro
-- =====================================================================
create or replace function public.barber_enter(p_email text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v text := public._barber_by_email(p_email);
begin
  begin
    if v is null then
      if public._log_throttle('bneg:' || lower(btrim(p_email)), 300) then
        perform public._log_embed('Acessos', '⛔ Barbeiro não autorizado tentou entrar',
          'Esse e-mail não está cadastrado como barbeiro.', 10038562, jsonb_build_array(
            public._log_f('📧 E-mail digitado', left(btrim(p_email), 120), false)));
      end if;
    elsif public._log_throttle('bok:' || v, 1800) then
      perform public._log_embed('Acessos', '💈 Barbeiro entrou no painel', '', 10181046, jsonb_build_array(
        public._log_f('💈 Barbeiro', coalesce((select name from public.barbers where id = v), v)),
        public._log_f('📧 E-mail', lower(btrim(p_email)))));
    end if;
  exception when others then
    null;
  end;
  return v;
end $$;

create or replace function public.log_acesso(p_tipo text, p_painel text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_email text; v_nome text;
begin
  if v_uid is null then return; end if;
  if p_tipo not in ('entrada', 'negado', 'logout') or p_painel not in ('dono', 'paineldono') then return; end if;
  select email into v_email from auth.users where id = v_uid;
  v_nome := case p_painel when 'dono' then 'painel financeiro' else 'paineldono' end;
  if p_tipo = 'entrada' then
    if public._log_throttle('ent:' || v_uid::text || ':' || p_painel, 1800) then
      perform public._log_embed('Acessos', '🔓 Entrou no ' || v_nome, '', 5763719, jsonb_build_array(
        public._log_f('📧 E-mail', coalesce(v_email, '?'))));
    end if;
  elsif p_tipo = 'negado' then
    if public._log_throttle('neg:' || v_uid::text || ':' || p_painel, 300) then
      perform public._log_embed('Acessos', '⛔ Acesso NEGADO ao ' || v_nome,
        'A conta existe, mas não está liberada para este painel.', 10038562, jsonb_build_array(
          public._log_f('📧 E-mail', coalesce(v_email, '?'))));
    end if;
  else
    delete from public.log_throttle where chave = 'ent:' || v_uid::text || ':' || p_painel;
    perform public._log_embed('Acessos', '🚪 Saiu do ' || v_nome, '', 9807270, jsonb_build_array(
      public._log_f('📧 E-mail', coalesce(v_email, '?'))));
  end if;
exception when others then
  null;
end $$;
revoke all on function public.log_acesso(text, text) from public, anon;
grant execute on function public.log_acesso(text, text) to authenticated;

-- =====================================================================
-- Ranking e fechamento do dia
-- =====================================================================

-- Ranking de cortes entre duas datas (🥇🥈🥉 e depois 4º, 5º...). Devolve null se não houver corte.
create or replace function public._log_ranking(p_ini date, p_fim date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(
    (case x.pos when 1 then '🥇' when 2 then '🥈' when 3 then '🥉' else x.pos::text || 'º' end) ||
    ' **' || x.nome || '** — ' || x.n::text || case when x.n = 1 then ' corte' else ' cortes' end ||
    ' · ' || public._log_brl(x.tot), E'\n' order by x.pos)
  from (
    select row_number() over (order by count(*) desc, sum(l.amount) desc, coalesce(b.name, l.barber_id)) as pos,
           coalesce(b.name, l.barber_id, '?') as nome, count(*) as n, sum(l.amount) as tot
    from public.lancamentos l
    left join public.barbers b on b.id = l.barber_id
    where l.kind = 'corte' and l.entry_date between p_ini and p_fim
    group by l.barber_id, b.name
  ) x;
$$;
revoke all on function public._log_ranking(date, date) from public, anon, authenticated;

-- Fechamento do dia. Sem argumento = hoje (horário de Brasília). Ex.: select public.resumo_do_dia('2026-12-05');
create or replace function public.resumo_do_dia(p_data date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dia date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
  v_ini date;
  v_in numeric; v_n integer; v_out numeric; v_nout integer; v_saldo numeric;
  v_mes_in numeric; v_mes_out numeric;
  v_rank_dia text; v_rank_mes text; v_serv text; v_saidas text; v_top text; v_top_n integer;
  v_c jsonb; v_desc text;
  v_meses text[] := array['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
begin
  v_ini := date_trunc('month', v_dia)::date;

  select coalesce(sum(amount), 0), count(*) into v_in, v_n
    from public.lancamentos where kind = 'corte' and entry_date = v_dia;
  select coalesce(sum(amount), 0), count(*) into v_out, v_nout
    from public.lancamentos where kind = 'saida' and entry_date = v_dia;
  v_saldo := v_in - v_out;

  select coalesce(sum(amount) filter (where kind = 'corte'), 0), coalesce(sum(amount) filter (where kind = 'saida'), 0)
    into v_mes_in, v_mes_out
    from public.lancamentos where entry_date between v_ini and v_dia;

  v_rank_dia := public._log_ranking(v_dia, v_dia);
  v_rank_mes := public._log_ranking(v_ini, v_dia);

  select coalesce(b.name, l.barber_id), count(*) into v_top, v_top_n
    from public.lancamentos l left join public.barbers b on b.id = l.barber_id
    where l.kind = 'corte' and l.entry_date = v_dia
    group by l.barber_id, b.name
    order by count(*) desc, sum(l.amount) desc, coalesce(b.name, l.barber_id)
    limit 1;

  select description || ' (' || count(*)::text || 'x)' into v_serv
    from public.lancamentos where kind = 'corte' and entry_date = v_dia
    group by description order by count(*) desc, description limit 1;

  select string_agg('• ' || x.description || ' — ' || public._log_brl(x.amount), E'\n' order by x.amount desc)
    into v_saidas
    from (select description, amount from public.lancamentos
          where kind = 'saida' and entry_date = v_dia order by amount desc limit 8) x;

  if v_n = 0 then
    v_desc := 'Nenhum corte foi lançado neste dia.';
  else
    v_desc := '👑 **Destaque do dia:** ' || v_top || ' com ' || v_top_n::text || case when v_top_n = 1 then ' corte.' else ' cortes.' end;
  end if;

  v_c := jsonb_build_array(
    public._log_f('💰 Entrou', public._log_brl(v_in)),
    public._log_f('💸 Saiu', public._log_brl(v_out)),
    public._log_f(case when v_saldo < 0 then '📉 Saldo do dia' else '📈 Saldo do dia' end, public._log_brl(v_saldo)),
    public._log_f('✂️ Cortes', v_n::text),
    public._log_f('🎯 Ticket médio', public._log_brl(case when v_n > 0 then round(v_in / v_n, 2) else 0 end)),
    public._log_f('⭐ Mais pedido', coalesce(v_serv, '—')));
  v_c := v_c || jsonb_build_array(
    public._log_f('🏆 Ranking do dia', coalesce(v_rank_dia, 'Sem cortes hoje.'), false));
  if v_saidas is not null then
    v_c := v_c || jsonb_build_array(public._log_f('📋 Saídas do dia', v_saidas, false));
  end if;
  v_c := v_c || jsonb_build_array(
    public._log_f('📅 Ranking de ' || v_meses[extract(month from v_dia)::int] || ' (até hoje)', coalesce(v_rank_mes, 'Sem cortes no mês.'), false),
    public._log_f('📆 Acumulado do mês',
      'Entrou ' || public._log_brl(v_mes_in) || ' · Saiu ' || public._log_brl(v_mes_out) || ' · Saldo ' || public._log_brl(v_mes_in - v_mes_out), false));

  perform public._log_embed('Fechamento do dia', '🏆 Fechamento · ' || public._log_data(v_dia), v_desc, 15844367, v_c);
end $$;
revoke all on function public.resumo_do_dia(date) from public, anon, authenticated;

-- Agenda o fechamento todo dia às 21h (Brasília = 00:00 UTC). Precisa do pg_cron.
-- Quer outro horário? Veja o README (seção "Fechamento do dia").
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron indisponível. Ative em Database > Extensions > pg_cron e rode este arquivo de novo.';
  end;
  if to_regnamespace('cron') is not null then
    if exists (select 1 from cron.job where jobname = 'resumo-do-dia') then
      perform cron.unschedule('resumo-do-dia');
    end if;
    perform cron.schedule('resumo-do-dia', '0 0 * * *', 'select public.resumo_do_dia()');
  end if;
exception when others then
  raise notice 'Não foi possível agendar o fechamento do dia: %', sqlerrm;
end $$;

-- =====================================================================
-- Demonstração: manda UMA mensagem com vários cartões para você ver as cores. Rode: select public.log_demo();
-- =====================================================================
create or replace function public.log_demo()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_fallback text; v_demo jsonb; r record;
begin
  select webhook_url into v_fallback from public.log_config where id = 1;
  v_demo := jsonb_build_array(
    jsonb_build_object('cat', 'Financeiro', 'e', public._log_embed_json('Financeiro', '✂️ Novo corte lançado', '**R$ 55,00** · Corte + barba', 5763719, jsonb_build_array(
      public._log_f('💰 Valor', 'R$ 55,00'), public._log_f('💈 Barbeiro', 'Rafael'), public._log_f('📅 Data', public._log_data(current_date)),
      public._log_f('📊 Barbeiro neste dia', '3 cortes · R$ 165,00', false)))),
    jsonb_build_object('cat', 'Financeiro', 'e', public._log_embed_json('Financeiro', '💸 Nova saída registrada', '**R$ 120,00** · Produtos', 15548997, jsonb_build_array(
      public._log_f('💰 Valor', 'R$ 120,00'), public._log_f('📅 Data', public._log_data(current_date)),
      public._log_f('📉 Saídas do mês', 'R$ 840,00')))),
    jsonb_build_object('cat', 'Financeiro', 'e', public._log_embed_json('Financeiro', '🗑️ Corte removido', '**R$ 55,00** · Corte', 15105570, jsonb_build_array(
      public._log_f('👤 Por', 'dono@exemplo.com')))),
    jsonb_build_object('cat', 'Serviços', 'e', public._log_embed_json('Serviços', '✏️ Serviço alterado', '', 3447003, jsonb_build_array(
      public._log_f('🧾 Serviço', 'Corte', false),
      public._log_f('💰 Valor', E'**Antes:** R$ 55,00\n**Agora:** R$ 60,00', false),
      public._log_f('📝 Descrição', E'**Antes:** Tesoura ou máquina\n**Agora:** Tesoura, máquina e navalha', false)))),
    jsonb_build_object('cat', 'Equipe', 'e', public._log_embed_json('Equipe', '💈 Novo barbeiro adicionado', '', 10181046, jsonb_build_array(
      public._log_f('💈 Barbeiro', 'Diego Tavares', false)))),
    jsonb_build_object('cat', 'Equipe', 'e', public._log_embed_json('Equipe', '📧 E-mail de barbeiro liberado', 'Esse e-mail já pode entrar no painel do barbeiro.', 15418782, jsonb_build_array(
      public._log_f('📧 E-mail de acesso', 'diego@exemplo.com', false)))),
    jsonb_build_object('cat', 'Acessos', 'e', public._log_embed_json('Acessos', '🔐 Login realizado', '', 1752220, jsonb_build_array(
      public._log_f('📧 E-mail', 'dono@exemplo.com'), public._log_f('🔑 Acessos', 'administrador')))),
    jsonb_build_object('cat', 'Acessos', 'e', public._log_embed_json('Acessos', '⛔ Acesso NEGADO ao paineldono', 'A conta existe, mas não está liberada para este painel.', 10038562, '[]'::jsonb)),
    jsonb_build_object('cat', 'Contas', 'e', public._log_embed_json('Contas', '🔑 Senha alterada', 'A senha foi trocada (ela nunca aparece nos logs).', 15965202, jsonb_build_array(
      public._log_f('📧 E-mail', 'dono@exemplo.com')))),
    jsonb_build_object('cat', 'Fechamento do dia', 'e', public._log_embed_json('Fechamento do dia', '🏆 Fechamento · ' || public._log_data(current_date),
      '👑 **Destaque do dia:** Rafael com 8 cortes.', 15844367, jsonb_build_array(
        public._log_f('🏆 Ranking do dia', E'🥇 **Rafael** — 8 cortes · R$ 440,00\n🥈 **Diego** — 6 cortes · R$ 330,00\n🥉 **Marcos** — 4 cortes · R$ 220,00', false)))));

  -- uma mensagem por webhook (cada canal recebe só os exemplos dele)
  for r in
    select coalesce(nullif(btrim(c.webhook_url), ''), v_fallback) as url, jsonb_agg(x.e order by x.ord) as embeds
    from (select t.j ->> 'cat' as cat, t.j -> 'e' as e, t.ord from jsonb_array_elements(v_demo) with ordinality as t(j, ord)) x
    left join public.log_canais c on c.canal = public._log_canal(x.cat)
    group by coalesce(nullif(btrim(c.webhook_url), ''), v_fallback)
  loop
    if r.url is not null and btrim(r.url) <> '' then
      perform net.http_post(
        url := r.url,
        body := jsonb_build_object(
          'username', 'Barbearia Resenha · Logs',
          'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()),
          'embeds', r.embeds),
        headers := jsonb_build_object('Content-Type', 'application/json'));
    end if;
  end loop;
end $$;
revoke all on function public.log_demo() from public, anon, authenticated;

-- =====================================================================
-- Rede de segurança: erros dos logs, auditoria completa e restauração
-- =====================================================================

-- Se um log falhar, o motivo fica aqui (antes era engolido em silêncio). Veja: select * from public.log_erros order by quando desc;
create table if not exists public.log_erros (
  id bigserial primary key,
  quando timestamptz not null default now(),
  origem text,
  operacao text,
  tabela text,
  erro text
);
alter table public.log_erros enable row level security;
revoke all on public.log_erros from anon, authenticated;

create or replace function public._log_erro(p_origem text, p_op text, p_tabela text, p_erro text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.log_erros (origem, operacao, tabela, erro) values (p_origem, p_op, p_tabela, left(p_erro, 500));
  delete from public.log_erros where quando < now() - interval '30 days';
exception when others then
  null;
end $$;

-- Auditoria: guarda no banco TODA inclusão, alteração e remoção (com a linha inteira antes e depois).
-- Mesmo que o Discord falhe, nada se perde, e dá para restaurar o que foi removido.
create table if not exists public.auditoria (
  id bigserial primary key,
  quando timestamptz not null default now(),
  tabela text not null,
  operacao text not null,
  quem text,
  antes jsonb,
  depois jsonb
);
create index if not exists auditoria_quando_idx on public.auditoria (quando desc);
create index if not exists auditoria_tabela_idx on public.auditoria (tabela, operacao, quando desc);
alter table public.auditoria enable row level security;
revoke all on public.auditoria from anon, authenticated;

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
  v_quem := case when (select auth.uid()) is not null then public._log_quem()
                 else coalesce(nullif(v ->> 'created_email', ''), 'SQL Editor / sistema') end;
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

do $$
declare t text;
begin
  foreach t in array array['lancamentos', 'services', 'barbers', 'barber_emails', 'admin_emails', 'painel_emails',
                           'shop_settings', 'business_hours', 'barber_hours', 'barber_blocks', 'appointments'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists auditoria on public.%I', t);
      execute format('create trigger auditoria after insert or update or delete on public.%I
                      for each row execute function public.trg_auditoria()', t);
    end if;
  end loop;
end $$;

-- Restaura UM corte/saída removido (use o id da tabela auditoria). Ex.: select public.restaurar_lancamento(12);
create or replace function public.restaurar_lancamento(p_auditoria_id bigint)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare a record;
begin
  select * into a from public.auditoria where id = p_auditoria_id and tabela = 'lancamentos' and operacao = 'DELETE';
  if not found then return 'Não encontrei essa remoção na auditoria.'; end if;
  insert into public.lancamentos
    select (jsonb_populate_record(null::public.lancamentos, a.antes)).*
  on conflict (id) do nothing;
  return 'Restaurado.';
end $$;

-- Restaura TODOS os cortes/saídas removidos desde uma data (padrão: últimos 7 dias). Devolve quantos voltaram.
-- Ex.: select public.restaurar_lancamentos_removidos(now() - interval '1 day');
create or replace function public.restaurar_lancamentos_removidos(p_desde timestamptz default now() - interval '7 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  with rec as (
    select distinct on (a.antes ->> 'id') a.antes
    from public.auditoria a
    where a.tabela = 'lancamentos' and a.operacao = 'DELETE' and a.quando >= p_desde
    order by a.antes ->> 'id', a.quando desc
  ), ins as (
    insert into public.lancamentos
      select (jsonb_populate_record(null::public.lancamentos, rec.antes)).* from rec
    on conflict (id) do nothing
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;

-- Diagnóstico: o que está ligado e o que deu erro. Rode: select * from public.log_status();
create or replace function public.log_status()
returns table (item text, situacao text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'canal: ' || c,
         case when exists (select 1 from public.log_canais where canal = c and btrim(webhook_url) <> '') then 'webhook próprio'
              when exists (select 1 from public.log_config where id = 1 and btrim(webhook_url) <> '') then 'usa o webhook geral'
              else 'SEM webhook (nada é enviado)' end
  from unnest(array['acessos', 'contas', 'produtos', 'financeiro', 'equipe', 'configuracoes', 'agenda', 'fechamento']) as c
  union all
  select 'gatilho de log: ' || t,
         case when exists (select 1 from pg_trigger g join pg_class k on k.oid = g.tgrelid join pg_namespace n on n.oid = k.relnamespace
                           where n.nspname = 'public' and k.relname = t and not g.tgisinternal
                             and g.tgname in ('log_config', 'log_lancamentos', 'log_appointments'))
              then 'ligado' else 'NÃO ligado' end
  from unnest(array['lancamentos', 'services', 'barbers', 'barber_emails', 'admin_emails', 'painel_emails',
                    'shop_settings', 'business_hours', 'barber_hours', 'barber_blocks']) as t
  union all
  select 'gatilho de login/contas', case when exists (select 1 from pg_trigger where tgname = 'log_auth_users' and not tgisinternal) then 'ligado' else 'NÃO ligado' end
  union all
  select 'auditoria (linhas guardadas)', count(*)::text from public.auditoria
  union all
  select 'erros de log (últimos 7 dias)', count(*)::text from public.log_erros where quando > now() - interval '7 days';
$$;

revoke all on function public._log_erro(text, text, text, text), public.trg_auditoria(),
  public.restaurar_lancamento(bigint), public.restaurar_lancamentos_removidos(timestamptz), public.log_status()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
