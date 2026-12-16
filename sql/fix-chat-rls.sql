-- RLS profiles sin recursion + columnas de leido en messages
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('barber', 'admin')
  );
$$;
revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to anon, authenticated;

alter table public.profiles enable row level security;
drop policy if exists "Users view own profile" on public.profiles;
drop policy if exists "Staff view all profiles" on public.profiles;
drop policy if exists "Users insert own profile" on public.profiles;
drop policy if exists "Users update own profile" on public.profiles;
drop policy if exists "Staff update profiles loyalty" on public.profiles;

create policy "Users view own profile" on public.profiles for select using (auth.uid() = id);
create policy "Staff view all profiles" on public.profiles for select using (public.is_staff());
create policy "Users insert own profile" on public.profiles for insert with check (auth.uid() = id);
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id);
create policy "Staff update profiles loyalty" on public.profiles for update using (public.is_staff()) with check (public.is_staff());

alter table public.profiles add column if not exists apellido text default '';

alter table public.messages add column if not exists read_by_barber boolean default false;
alter table public.messages add column if not exists read_by_client boolean default false;

-- staff puede marcar leidos
drop policy if exists "Staff update messages" on public.messages;
create policy "Staff update messages" on public.messages for update using (public.is_staff());
drop policy if exists "Client update own messages read" on public.messages;
create policy "Client update own messages read" on public.messages for update
  using (client_id = auth.uid());

grant update on public.messages to authenticated;

alter publication supabase_realtime add table public.messages;
