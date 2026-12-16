-- Dirección del local para mensajes al confirmar turno
alter table public.site_settings
  add column if not exists barber_address text default '',
  add column if not exists barber_maps_url text default '';
