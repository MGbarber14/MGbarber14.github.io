-- Habilitar realtime para que la web se actualice sola
alter publication supabase_realtime add table public.services;
alter publication supabase_realtime add table public.gallery;
alter publication supabase_realtime add table public.schedule_weeks;

-- Por si faltan grants de update
grant select, insert, update, delete on table public.services to authenticated;
grant select on table public.services to anon;
