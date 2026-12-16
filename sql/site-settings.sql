-- Contenido editable de la web (una sola fila)
create table if not exists public.site_settings (
  id int primary key default 1 check (id = 1),
  section_title text default 'Todo claro',
  section_subtitle text default 'Cómo es sacar turno con nosotros',
  step1_title text default '1. Elegís día y hora',
  step1_text text default 'Mirás los horarios libres y pedís el que te quede cómodo.',
  step2_title text default '2. Maxi confirma',
  step2_text text default 'Te queda pendiente hasta que el barbero acepte el turno.',
  step3_title text default '3. Chat si hace falta',
  step3_text text default 'Domicilio o un detalle: hablan por el chat del turno.',
  hours_weekday_label text default 'Lunes a viernes',
  hours_weekday_value text default '14–17 · 20–22',
  hours_saturday_label text default 'Sábados',
  hours_saturday_value text default '15–21',
  whatsapp_label text default 'WhatsApp',
  whatsapp_number text default '5493364540945',
  whatsapp_display text default '3364 54-0945',
  brand_subtitle text default 'San Nicolás · La Emilia',
  updated_at timestamptz default now()
);

insert into public.site_settings (id) values (1)
on conflict (id) do nothing;

alter table public.site_settings enable row level security;

drop policy if exists "Public read site settings" on public.site_settings;
create policy "Public read site settings"
  on public.site_settings for select
  using (true);

drop policy if exists "Staff manage site settings" on public.site_settings;
create policy "Staff manage site settings"
  on public.site_settings for all
  using (public.is_staff())
  with check (public.is_staff());

grant select on table public.site_settings to anon, authenticated;
grant all on table public.site_settings to authenticated;

-- realtime (si ya está, puede fallar: no importa)
do $$ begin
  alter publication supabase_realtime add table public.site_settings;
exception when others then null;
end $$;
