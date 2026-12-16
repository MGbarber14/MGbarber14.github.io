-- =========================================================
-- MGbarber: arreglar login (RLS sin recursión) + chat
-- Correr TODO en Supabase → SQL Editor → Run
-- =========================================================

-- 1) Función staff SIN bucle RLS
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('barber', 'admin')
  );
$$;

revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to anon, authenticated;

-- 2) Políticas profiles sin recursión
alter table public.profiles enable row level security;

drop policy if exists "Users view own profile" on public.profiles;
drop policy if exists "Staff view all profiles" on public.profiles;
drop policy if exists "Users insert own profile" on public.profiles;
drop policy if exists "Users update own profile" on public.profiles;
drop policy if exists "Staff update profiles loyalty" on public.profiles;
drop policy if exists "Enable read for users" on public.profiles;

create policy "Users view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Staff view all profiles"
  on public.profiles for select
  using (public.is_staff());

create policy "Users insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users update own profile"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Staff update profiles loyalty"
  on public.profiles for update
  using (public.is_staff())
  with check (public.is_staff());

-- 3) Barbero con rol
insert into public.profiles (id, email, nombre, telefono, role)
select
  id,
  email,
  coalesce(raw_user_meta_data->>'nombre', 'Maxi'),
  coalesce(raw_user_meta_data->>'telefono', '3364540945'),
  'barber'
from auth.users
where lower(email) = lower('barbermaxi791@gmail.com')
on conflict (id) do update
set role = 'barber',
    email = excluded.email;

-- 4) Chat: columnas + appointment_id opcional
alter table public.profiles add column if not exists apellido text default '';

alter table public.messages add column if not exists client_id uuid references public.profiles(id);
alter table public.messages add column if not exists read_by_barber boolean default false;
alter table public.messages add column if not exists read_by_client boolean default false;
alter table public.messages add column if not exists sender_role text default 'client';

-- permitir chat sin turno específico
do $$
begin
  alter table public.messages alter column appointment_id drop not null;
exception when others then
  null;
end $$;

-- 5) Políticas messages
alter table public.messages enable row level security;

drop policy if exists "Participants read messages" on public.messages;
drop policy if exists "Participants insert messages" on public.messages;
drop policy if exists "Staff read all messages" on public.messages;
drop policy if exists "Staff manage messages" on public.messages;
drop policy if exists "Staff update messages" on public.messages;
drop policy if exists "Client update own messages read" on public.messages;
drop policy if exists "Users read own client messages" on public.messages;
drop policy if exists "Users insert own client messages" on public.messages;

create policy "Users read own client messages"
  on public.messages for select
  using (
    public.is_staff()
    or client_id = auth.uid()
  );

create policy "Users insert own client messages"
  on public.messages for insert
  with check (
    sender_id = auth.uid()
    and (
      public.is_staff()
      or client_id = auth.uid()
    )
  );

create policy "Staff update messages"
  on public.messages for update
  using (public.is_staff());

create policy "Client update own messages read"
  on public.messages for update
  using (client_id = auth.uid());

grant select, insert, update on table public.messages to authenticated;

-- 6) Realtime (si dice already member, está ok)
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when others then
  null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when others then
  null;
end $$;

-- 7) Verificar barbero
select id, email, role from public.profiles
where lower(email) = lower('barbermaxi791@gmail.com');
