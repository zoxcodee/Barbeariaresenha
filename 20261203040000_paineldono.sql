-- Paineldono: MESMAS funções do dono, mas a entrada em paineldono.html é exclusiva
-- dos e-mails de public.painel_emails. Rode DEPOIS de todas as outras. Pode rodar de novo.
--
-- * Quem está em painel_emails vira administrador completo (mesmas funções do dono).
-- * Quem é só administrador (admin_emails) NÃO consegue abrir o paineldono.html.
-- * Nenhum painel consegue adicionar ou remover e-mails desta lista (só o SQL Editor).

create table if not exists public.painel_emails (
  email text primary key check (email = lower(btrim(email))),
  created_at timestamptz not null default now()
);
alter table public.painel_emails enable row level security;

-- TRANCADA: nenhum painel (nem dono, nem paineldono) lê ou altera esta lista.
-- Só quem tem acesso ao Supabase (SQL Editor / Table Editor) libera ou tira e-mails.
drop policy if exists "Admins manage painel emails" on public.painel_emails;
revoke all on public.painel_emails from anon, authenticated;

-- Porta do paineldono: só e-mail confirmado que está em painel_emails.
create or replace function public.is_painel()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as u
    join public.painel_emails as e on e.email = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  );
$$;
revoke all on function public.is_painel() from public, anon;
grant execute on function public.is_painel() to authenticated;

-- is_admin() passa a incluir painel_emails, então o dono do paineldono tem todas as funções.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()))
    or exists (
      select 1
      from auth.users as u
      join public.admin_emails as e on e.email = lower(u.email)
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null
    )
    or exists (
      select 1
      from auth.users as u
      join public.painel_emails as e on e.email = lower(u.email)
      where u.id = (select auth.uid()) and u.email_confirmed_at is not null
    );
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- Política do financeiro como era antes (garante que nada limitado ficou de uma versão anterior).
drop policy if exists lanc_select on public.lancamentos;
create policy lanc_select on public.lancamentos for select to authenticated
  using (public.is_admin() or (kind = 'corte' and public.my_barber_id() is not null));

notify pgrst, 'reload schema';

-- Liberar o dono do paineldono (SOMENTE assim, pelo SQL Editor do Supabase; e-mail em minúsculas):
-- insert into public.painel_emails (email) values ('email-dele@exemplo.com') on conflict do nothing;
