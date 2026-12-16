-- Tarjeta de fidelidad MGbarber
-- 6 sellos → próximo corte local gratis

alter table public.profiles
  add column if not exists loyalty_stamps int not null default 0,
  add column if not exists loyalty_free_available boolean not null default false,
  add column if not exists loyalty_unseen int not null default 0,
  add column if not exists loyalty_lifetime int not null default 0;

alter table public.appointments
  add column if not exists used_free_reward boolean not null default false;

alter table public.services
  add column if not exists is_loyalty_reward boolean not null default false;

-- Corte en local = puede ser el premio gratis
update public.services
set is_loyalty_reward = true
where is_loyalty_reward = false
  and (
    lower(name) like '%local%'
    or lower(name) like '%corte%'
  )
  and lower(name) not like '%domicilio%'
  and lower(name) not like '%emilia%'
  and lower(name) not like '%nicol%';

-- Si ninguno quedó, marcar el más barato activo
update public.services s
set is_loyalty_reward = true
where s.id = (
  select id from public.services
  where active = true
  order by price asc nulls last
  limit 1
)
and not exists (
  select 1 from public.services where is_loyalty_reward = true
);

-- Staff puede actualizar sellos de clientes
drop policy if exists "Staff update profiles loyalty" on public.profiles;
create policy "Staff update profiles loyalty"
  on public.profiles for update
  using (public.is_staff())
  with check (public.is_staff());

-- Realtime para que el cliente vea el sello
alter publication supabase_realtime add table public.profiles;
