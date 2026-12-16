-- Correr TODO esto si Publicar no hace nada
create table if not exists public.gallery (
  id bigint generated always as identity primary key,
  title text default '',
  image_url text not null,
  sort_order int default 0,
  active boolean default true,
  created_at timestamptz default now()
);

alter table public.gallery enable row level security;

drop policy if exists "Public read gallery" on public.gallery;
drop policy if exists "Staff manage gallery" on public.gallery;

create policy "Public read gallery"
  on public.gallery for select using (active = true);

create policy "Staff manage gallery"
  on public.gallery for all
  using (
    coalesce(public.is_staff(), false)
    or (auth.jwt() ->> 'email') in ('barbermaxi791@gmail.com')
  )
  with check (
    coalesce(public.is_staff(), false)
    or (auth.jwt() ->> 'email') in ('barbermaxi791@gmail.com')
  );

grant usage on schema public to anon, authenticated;
grant select on public.gallery to anon, authenticated;
grant all on public.gallery to authenticated;
grant usage, select on all sequences in schema public to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cuts', 'cuts', true, 5242880,
  array['image/jpeg','image/png','image/webp','image/jpg']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Policies storage (limpiar y recrear)
drop policy if exists "Public read cuts" on storage.objects;
drop policy if exists "Staff upload cuts" on storage.objects;
drop policy if exists "Staff update cuts" on storage.objects;
drop policy if exists "Staff delete cuts" on storage.objects;

create policy "Public read cuts"
  on storage.objects for select
  using (bucket_id = 'cuts');

create policy "Staff upload cuts"
  on storage.objects for insert
  with check (
    bucket_id = 'cuts'
    and auth.role() = 'authenticated'
  );

create policy "Staff update cuts"
  on storage.objects for update
  using (bucket_id = 'cuts' and auth.role() = 'authenticated');

create policy "Staff delete cuts"
  on storage.objects for delete
  using (bucket_id = 'cuts' and auth.role() = 'authenticated');
