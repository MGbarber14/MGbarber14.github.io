-- Nombre y apellido separados + trigger actualizado
alter table public.profiles add column if not exists apellido text default '';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, nombre, apellido, telefono, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nombre', ''),
    coalesce(new.raw_user_meta_data->>'apellido', ''),
    coalesce(new.raw_user_meta_data->>'telefono', ''),
    new.email,
    'client'
  )
  on conflict (id) do update set
    nombre = coalesce(nullif(excluded.nombre, ''), public.profiles.nombre),
    apellido = coalesce(nullif(excluded.apellido, ''), public.profiles.apellido),
    telefono = coalesce(nullif(excluded.telefono, ''), public.profiles.telefono),
    email = excluded.email;
  return new;
end;
$$;
