-- =============================================
-- MGbarber - Setup completo
-- Correr TODO en SQL Editor de Supabase
-- =============================================

-- Perfiles (clientes + barbero)
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  nombre text not null default '',
  telefono text not null default '',
  email text not null default '',
  role text not null default 'client' check (role in ('client', 'barber', 'admin')),
  created_at timestamptz default now()
);

-- Servicios
create table if not exists public.services (
  id bigint generated always as identity primary key,
  name text not null,
  slug text not null unique,
  duration_min int not null default 60,
  price numeric not null default 0,
  price_note text default '',
  description text default '',
  is_home boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 0
);

-- Turnos / citas
create table if not exists public.appointments (
  id uuid default gen_random_uuid() primary key,
  client_id uuid references public.profiles(id) on delete set null,
  service_id bigint references public.services(id) on delete set null,
  service_name text not null default '',
  service_price numeric not null default 0,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pendiente'
    check (status in (
      'pendiente', 'confirmado', 'rechazado',
      'finalizado_pagado', 'no_se_presento', 'no_pago', 'cancelado'
    )),
  client_nombre text not null default '',
  client_telefono text not null default '',
  notas text default '',
  barber_note text default '',
  created_at timestamptz default now()
);

-- Chat (se limpia cada 2 semanas con job o a mano)
create table if not exists public.messages (
  id uuid default gen_random_uuid() primary key,
  appointment_id uuid references public.appointments(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  sender_role text not null check (sender_role in ('client', 'barber', 'admin')),
  body text not null,
  created_at timestamptz default now()
);

-- Índices
create index if not exists appointments_starts_at_idx on public.appointments(starts_at);
create index if not exists appointments_status_idx on public.appointments(status);
create index if not exists appointments_client_id_idx on public.appointments(client_id);
create index if not exists messages_appointment_id_idx on public.messages(appointment_id);
create index if not exists messages_created_at_idx on public.messages(created_at);

-- RLS
alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.appointments enable row level security;
alter table public.messages enable row level security;

-- Profiles
drop policy if exists "Users view own profile" on public.profiles;
create policy "Users view own profile"
  on public.profiles for select using (auth.uid() = id);

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile"
  on public.profiles for insert with check (auth.uid() = id);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update using (auth.uid() = id);

-- Barbero/admin ven todos los perfiles (cambiar email después)
drop policy if exists "Staff view all profiles" on public.profiles;
create policy "Staff view all profiles"
  on public.profiles for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('barber', 'admin')
    )
  );

-- Services: lectura pública de activos
drop policy if exists "Public read active services" on public.services;
create policy "Public read active services"
  on public.services for select using (active = true);

drop policy if exists "Staff manage services" on public.services;
create policy "Staff manage services"
  on public.services for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('barber', 'admin')
    )
  );

-- Appointments
-- Ocupación de horarios (pendiente/confirmado) visible para armar la grilla
drop policy if exists "Public read occupied slots" on public.appointments;
create policy "Public read occupied slots"
  on public.appointments for select
  using (status in ('pendiente', 'confirmado'));

drop policy if exists "Clients view own appointments" on public.appointments;
create policy "Clients view own appointments"
  on public.appointments for select using (auth.uid() = client_id);

drop policy if exists "Clients create appointments" on public.appointments;
create policy "Clients create appointments"
  on public.appointments for insert with check (auth.uid() = client_id);

drop policy if exists "Clients cancel own pending" on public.appointments;
create policy "Clients cancel own pending"
  on public.appointments for update
  using (auth.uid() = client_id and status in ('pendiente', 'confirmado'))
  with check (auth.uid() = client_id);

drop policy if exists "Staff manage appointments" on public.appointments;
create policy "Staff manage appointments"
  on public.appointments for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('barber', 'admin')
    )
  );

-- Messages: participantes del turno + staff
drop policy if exists "Participants read messages" on public.messages;
create policy "Participants read messages"
  on public.messages for select
  using (
    exists (
      select 1 from public.appointments a
      where a.id = appointment_id
        and (
          a.client_id = auth.uid()
          or exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.role in ('barber', 'admin')
          )
        )
    )
  );

drop policy if exists "Participants send messages" on public.messages;
create policy "Participants send messages"
  on public.messages for insert
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.appointments a
      where a.id = appointment_id
        and (
          a.client_id = auth.uid()
          or exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.role in ('barber', 'admin')
          )
        )
    )
  );

-- Trigger perfil al registrarse
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, nombre, telefono, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nombre', ''),
    coalesce(new.raw_user_meta_data->>'telefono', ''),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'role', 'client')
  )
  on conflict (id) do update set
    nombre = excluded.nombre,
    telefono = excluded.telefono,
    email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Servicios iniciales
insert into public.services (name, slug, duration_min, price, price_note, description, is_home, sort_order)
values
  ('Corte en local', 'corte-local', 60, 7000, '', 'Corte en el local. Turnos de 1 hora.', false, 1),
  ('Domicilio La Emilia', 'domicilio-emilia', 60, 9000, '', 'Atención a domicilio en La Emilia.', true, 2),
  ('Domicilio San Nicolás', 'domicilio-sannicolas', 60, 9500, 'Incluye $2.500 de viaje', 'Corte $7.000 + viaje $2.500.', true, 3)
on conflict (slug) do nothing;

-- Limpieza de mensajes > 14 días (correr a mano o programar)
create or replace function public.cleanup_old_messages()
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  delete from public.messages
  where created_at < now() - interval '14 days';
end;
$$;
