-- Semanas editables por el barbero
create table if not exists public.schedule_weeks (
  week_start date primary key,
  days jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

alter table public.schedule_weeks enable row level security;

drop policy if exists "Public read schedule" on public.schedule_weeks;
create policy "Public read schedule"
  on public.schedule_weeks for select
  using (true);

drop policy if exists "Staff manage schedule" on public.schedule_weeks;
create policy "Staff manage schedule"
  on public.schedule_weeks for all
  using (public.is_staff())
  with check (public.is_staff());

grant select on table public.schedule_weeks to anon, authenticated;
grant all on table public.schedule_weeks to authenticated;
