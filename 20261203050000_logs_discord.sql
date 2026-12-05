-- Logs no Discord (webhook). Rode DEPOIS de todas as outras. Pode rodar de novo.
--
-- O que vai para o canal: cadastro, e-mail confirmado, login, entrada/saída/negado nos painéis,
-- entrada do barbeiro, cortes (entradas), saídas (retiradas), remoções e alterações de lançamentos,
-- cortes/valores, barbeiros e e-mails, administradores, paineldono, configurações da barbearia
-- e agendamentos.
--
-- O endereço do webhook fica numa tabela TRANCADA (nenhum painel lê). Só o SQL Editor mexe nela.
-- Se o Discord ou o envio falhar, o site continua funcionando normalmente (o log nunca derruba nada).
-- NUNCA escreva o endereço do webhook neste arquivo nem suba ele para o GitHub.

create extension if not exists pg_net with schema extensions;

-- ---------- Configuração (webhook) e controle de repetição ----------
create table if not exists public.log_config (
  id integer primary key check (id = 1),
  webhook_url text not null
);
alter table public.log_config enable row level security;
revoke all on public.log_config from anon, authenticated;

create table if not exists public.log_throttle (
  chave text primary key,
  quando timestamptz not null default now()
);
alter table public.log_throttle enable row level security;
revoke all on public.log_throttle from anon, authenticated;

-- true = pode registrar agora; false = já registrou há menos de p_segundos (evita repetição/flood)
create or replace function public._log_throttle(p_chave text, p_segundos integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from public.log_throttle where quando < now() - interval '1 day';
  insert into public.log_throttle (chave, quando) values (p_chave, now())
  on conflict (chave) do update set quando = now()
    where public.log_throttle.quando < now() - make_interval(secs => p_segundos);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ---------- Envio para o Discord ----------
create or replace function public._log_discord(p_titulo text, p_texto text, p_cor integer default 3447003)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_url text;
begin
  select webhook_url into v_url from public.log_config where id = 1;
  if v_url is null or btrim(v_url) = '' then return; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'username', 'Barbearia Resenha · Logs',
      'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()),
      'embeds', jsonb_build_array(jsonb_build_object(
        'title', left(coalesce(p_titulo, ''), 250),
        'description', left(coalesce(p_texto, ''), 3500),
        'color', p_cor,
        'timestamp', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      ))
    ),
    headers := jsonb_build_object('Content-Type', 'application/json')
  );
exception when others then
  null;
end $$;

create or replace function public._log_quem()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select email from auth.users where id = (select auth.uid())), 'SQL Editor / sistema');
$$;

create or replace function public._log_brl(p_valor numeric)
returns text
language sql
immutable
set search_path = ''
as $$ select 'R$ ' || replace(to_char(coalesce(p_valor, 0), 'FM999999990.00'), '.', ','); $$;

create or replace function public._log_papeis(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(concat_ws(', ',
    case when exists (select 1 from public.admin_emails where email = lower(p_email)) then 'administrador' end,
    case when exists (select 1 from public.painel_emails where email = lower(p_email)) then 'paineldono' end,
    case when exists (select 1 from public.barber_emails where lower(email) = lower(p_email)) then 'barbeiro' end
  ), ''), 'sem acesso a painel');
$$;

revoke all on function public._log_throttle(text, integer), public._log_discord(text, text, integer),
  public._log_quem(), public._log_brl(numeric), public._log_papeis(text) from public, anon, authenticated;

-- ---------- Cadastro, e-mail confirmado e login ----------
create or replace function public.trg_log_auth_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public._log_discord('🆕 Novo cadastro',
      '**E-mail:** ' || coalesce(new.email, '?') || E'\n**E-mail confirmado:** ' ||
      case when new.email_confirmed_at is null then 'ainda não' else 'sim' end, 5763719);
  elsif tg_op = 'UPDATE' then
    if old.email_confirmed_at is null and new.email_confirmed_at is not null then
      perform public._log_discord('✅ E-mail confirmado', '**E-mail:** ' || coalesce(new.email, '?'), 5763719);
    end if;
    if new.last_sign_in_at is distinct from old.last_sign_in_at then
      perform public._log_discord('🔐 Login',
        '**E-mail:** ' || coalesce(new.email, '?') || E'\n**Acessos:** ' || public._log_papeis(new.email), 3447003);
    end if;
  end if;
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists log_auth_users on auth.users;
create trigger log_auth_users after insert or update on auth.users
  for each row execute function public.trg_log_auth_users();

-- ---------- Entradas (cortes) e saídas (retiradas) ----------
create or replace function public.trg_log_lancamentos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r public.lancamentos%rowtype; v_barb text; v_quem text; v_tit text; v_cor integer;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return new; end if;
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  select name into v_barb from public.barbers where id = r.barber_id;
  v_quem := case when (select auth.uid()) is not null then public._log_quem()
                 else coalesce(nullif(r.created_email, ''), 'sistema') end;
  if tg_op = 'INSERT' then
    v_tit := case when r.kind = 'corte' then '✂️ Entrada (corte)' else '💸 Saída (retirada)' end;
    v_cor := case when r.kind = 'corte' then 5763719 else 15548997 end;
  elsif tg_op = 'UPDATE' then
    v_tit := '✏️ Lançamento alterado'; v_cor := 3447003;
  else
    v_tit := '🗑️ Lançamento removido (' || case when r.kind = 'corte' then 'corte' else 'saída' end || ')'; v_cor := 15105570;
  end if;
  perform public._log_discord(v_tit,
    '**Valor:** ' || public._log_brl(r.amount) ||
    case when r.kind = 'corte' then E'\n**Barbeiro:** ' || coalesce(v_barb, r.barber_id, '?') else '' end ||
    E'\n**Descrição:** ' || coalesce(r.description, '') ||
    E'\n**Data:** ' || to_char(r.entry_date, 'DD/MM/YYYY') ||
    E'\n**Por:** ' || v_quem, v_cor);
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- ---------- Configurações, equipe e acessos ----------
create or replace function public.trg_log_config()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare r jsonb; v_acao text; v_det text; v_tit text; v_cor integer;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return new; end if;
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  v_acao := case tg_op when 'INSERT' then 'criado' when 'UPDATE' then 'alterado' else 'removido' end;
  v_cor := case tg_op when 'INSERT' then 5763719 when 'UPDATE' then 3447003 else 15105570 end;
  v_det := case tg_table_name
    when 'services' then '**Serviço:** ' || coalesce(r->>'name', '') ||
      E'\n**Valor:** R$ ' || replace(coalesce(r->>'price', '0'), '.', ',') ||
      E'\n**Ativo:** ' || case when (r->>'active')::boolean then 'sim' else 'não' end
    when 'barbers' then '**Barbeiro:** ' || coalesce(r->>'name', '') ||
      E'\n**Ativo:** ' || case when (r->>'active')::boolean then 'sim' else 'não' end
    when 'barber_emails' then '**Barbeiro (id):** ' || coalesce(r->>'barber_id', '') ||
      E'\n**E-mail de acesso:** ' || coalesce(r->>'email', '')
    when 'admin_emails' then '**E-mail:** ' || coalesce(r->>'email', '')
    when 'painel_emails' then '**E-mail:** ' || coalesce(r->>'email', '')
    when 'shop_settings' then 'Dados da barbearia (nome, contato, endereço, textos) foram atualizados.'
    else ''
  end;
  v_tit := case tg_table_name
    when 'services' then '🧾 Corte/serviço '
    when 'barbers' then '💈 Barbeiro '
    when 'barber_emails' then '📧 E-mail de barbeiro '
    when 'admin_emails' then '🛡️ Administrador '
    when 'painel_emails' then '🔒 Acesso ao paineldono '
    else '⚙️ Configurações '
  end || v_acao;
  perform public._log_discord(v_tit, v_det || E'\n**Por:** ' || public._log_quem(), v_cor);
  if tg_op = 'DELETE' then return old; end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- ---------- Agendamentos ----------
create or replace function public.trg_log_appointments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_barb text; v_serv text;
begin
  select name into v_barb from public.barbers where id = new.barber_id;
  select name into v_serv from public.services where id = new.service_id;
  if tg_op = 'INSERT' then
    perform public._log_discord('📅 Novo agendamento',
      '**Cliente:** ' || new.customer_name ||
      E'\n**Serviço:** ' || coalesce(v_serv, new.service_id) ||
      E'\n**Barbeiro:** ' || coalesce(v_barb, new.barber_id) ||
      E'\n**Quando:** ' || to_char(new.appointment_date, 'DD/MM/YYYY') || ' às ' || to_char(new.starts_at, 'HH24:MI'), 5763719);
  elsif new.status is distinct from old.status then
    perform public._log_discord('📅 Agendamento: ' || old.status || ' → ' || new.status,
      '**Cliente:** ' || new.customer_name ||
      E'\n**Barbeiro:** ' || coalesce(v_barb, new.barber_id) ||
      E'\n**Quando:** ' || to_char(new.appointment_date, 'DD/MM/YYYY') || ' às ' || to_char(new.starts_at, 'HH24:MI') ||
      E'\n**Por:** ' || public._log_quem(), 3447003);
  end if;
  return new;
exception when others then
  return new;
end $$;

-- ---------- Liga os gatilhos nas tabelas que existirem ----------
do $$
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
  if to_regclass('public.services') is not null then
    drop trigger if exists log_config on public.services;
    create trigger log_config after insert or update or delete on public.services
      for each row execute function public.trg_log_config();
  end if;
  if to_regclass('public.barbers') is not null then
    drop trigger if exists log_config on public.barbers;
    create trigger log_config after insert or update or delete on public.barbers
      for each row execute function public.trg_log_config();
  end if;
  if to_regclass('public.barber_emails') is not null then
    drop trigger if exists log_config on public.barber_emails;
    create trigger log_config after insert or update or delete on public.barber_emails
      for each row execute function public.trg_log_config();
  end if;
  if to_regclass('public.admin_emails') is not null then
    drop trigger if exists log_config on public.admin_emails;
    create trigger log_config after insert or update or delete on public.admin_emails
      for each row execute function public.trg_log_config();
  end if;
  if to_regclass('public.painel_emails') is not null then
    drop trigger if exists log_config on public.painel_emails;
    create trigger log_config after insert or update or delete on public.painel_emails
      for each row execute function public.trg_log_config();
  end if;
  if to_regclass('public.shop_settings') is not null then
    drop trigger if exists log_config on public.shop_settings;
    create trigger log_config after insert or update or delete on public.shop_settings
      for each row execute function public.trg_log_config();
  end if;
end $$;

-- ---------- Barbeiro entrando só com o e-mail (sem login do Supabase) ----------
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
        perform public._log_discord('⛔ Barbeiro: e-mail não cadastrado tentou entrar',
          '**E-mail digitado:** ' || left(btrim(p_email), 120), 15548997);
      end if;
    elsif public._log_throttle('bok:' || v, 1800) then
      perform public._log_discord('💈 Barbeiro entrou',
        '**Barbeiro:** ' || coalesce((select name from public.barbers where id = v), v) ||
        E'\n**E-mail:** ' || lower(btrim(p_email)), 3447003);
    end if;
  exception when others then
    null;
  end;
  return v;
end $$;

-- ---------- Entrada, saída e acesso negado nos painéis (chamado pelas páginas) ----------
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
  v_nome := case p_painel when 'dono' then 'painel do dono' else 'paineldono' end;
  if p_tipo = 'entrada' then
    if public._log_throttle('ent:' || v_uid::text || ':' || p_painel, 1800) then
      perform public._log_discord('🔓 Entrou no ' || v_nome, '**E-mail:** ' || coalesce(v_email, '?'), 5763719);
    end if;
  elsif p_tipo = 'negado' then
    if public._log_throttle('neg:' || v_uid::text || ':' || p_painel, 300) then
      perform public._log_discord('⛔ Acesso NEGADO ao ' || v_nome,
        '**E-mail:** ' || coalesce(v_email, '?') || E'\nA conta existe, mas não está liberada para este painel.', 15548997);
    end if;
  else
    delete from public.log_throttle where chave = 'ent:' || v_uid::text || ':' || p_painel;
    perform public._log_discord('🚪 Saiu do ' || v_nome, '**E-mail:** ' || coalesce(v_email, '?'), 9807270);
  end if;
exception when others then
  null;
end $$;
revoke all on function public.log_acesso(text, text) from public, anon;
grant execute on function public.log_acesso(text, text) to authenticated;

notify pgrst, 'reload schema';

-- ---------- DEPOIS de rodar este arquivo: coloque o webhook (só no SQL Editor) ----------
-- 1) Discord: canal > Editar canal > Integrações > Webhooks > Novo webhook > Copiar URL
-- 2) Rode (troque pela sua URL; NÃO salve a URL em arquivo do projeto):
--   insert into public.log_config (id, webhook_url) values (1, 'COLE_A_URL_AQUI')
--   on conflict (id) do update set webhook_url = excluded.webhook_url;
-- 3) Teste (deve chegar uma mensagem no canal):
--   select public._log_discord('✅ Teste de log', 'Se você viu isto, os logs estão funcionando.', 5763719);
