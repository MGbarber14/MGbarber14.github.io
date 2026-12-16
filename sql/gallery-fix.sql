-- Re-aplicar galería + storage (por si falló la subida)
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
create policy "Public read gallery"
  on public.gallery for select using (active = true);

drop policy if exists "Staff manage gallery" on public.gallery;
create policy "Staff manage gallery"
  on public.gallery for all
  using (
    public.is_staff()
    or (auth.jwt() ->> 'email') = 'barbermaxi791@gmail.com'
  )
  with check (
    public.is_staff()
    or (auth.jwt() ->> 'email') = 'barbermaxi791@gmail.com'
  );

grant select on table public.gallery to anon, authenticated;
grant insert, update, delete on table public.gallery to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cuts', 'cuts', true, 5242880,
  array['image/jpeg','image/png','image/webp','image/jpg']
)
on conflict (id) do update set public = true, file_size_limit = 5242880;

drop policy if exists "Public read cuts" on storage.objects;
create policy "Public read cuts"
  on storage.objects for select using (bucket_id = 'cuts');

drop policy if exists "Staff upload cuts" on storage.objects;
create policy "Staff upload cuts"
  on storage.objects for insert
  with check (
    bucket_id = 'cuts'
    and (
      public.is_staff()
      or (auth.jwt() ->> 'email') = 'barbermaxi791@gmail.com'
    )
  );

drop policy if exists "Staff update cuts" on storage.objects;
create policy "Staff update cuts"
  on storage.objects for update
  using (
    bucket_id = 'cuts'
    and (public.is_staff() or (auth.jwt() ->> 'email') = 'barbermaxi791@gmail.com')
  );

drop policy if exists "Staff delete cuts" on storage.objects;
create policy "Staff delete cuts"
  on storage.objects for delete
  using (
    bucket_id = 'cuts'
    and (public.is_staff() or (auth.jwt() ->> 'email') = 'barbermaxi791@gmail.com')
  );
