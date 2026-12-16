-- Contadores públicos + permisos de lectura de staff sobre perfiles con turnos
create or replace function public.public_stats()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'cuts', (
      select count(*)::int from public.appointments
      where status in ('finalizado_pagado', 'no_pago')
    ),
    'clients', (
      select count(*)::int from public.profiles
      where role is null or role not in ('barber', 'admin')
    ),
    'revenue', (
      select coalesce(sum(service_price), 0)::numeric from public.appointments
      where status = 'finalizado_pagado'
    )
  );
$$;

grant execute on function public.public_stats() to anon, authenticated;

-- Staff ya debería ver todos los profiles; si no, esta policy ayuda
drop policy if exists "Staff view all profiles" on public.profiles;
create policy "Staff view all profiles"
  on public.profiles for select
  using (public.is_staff());
