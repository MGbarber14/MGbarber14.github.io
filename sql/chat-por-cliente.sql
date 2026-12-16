-- Chat por persona (cliente), no por turno
alter table public.messages
  add column if not exists client_id uuid references public.profiles(id) on delete cascade;

-- Rellenar client_id desde el turno si falta
update public.messages m
set client_id = a.client_id
from public.appointments a
where m.appointment_id = a.id
  and m.client_id is null;

create index if not exists messages_client_id_idx on public.messages(client_id);

-- appointment_id puede quedar null en chats generales
alter table public.messages alter column appointment_id drop not null;

drop policy if exists "Participants read messages" on public.messages;
create policy "Participants read messages"
  on public.messages for select
  using (
    public.is_staff()
    or client_id = auth.uid()
    or exists (
      select 1 from public.appointments a
      where a.id = appointment_id and a.client_id = auth.uid()
    )
  );

drop policy if exists "Participants send messages" on public.messages;
create policy "Participants send messages"
  on public.messages for insert
  with check (
    sender_id = auth.uid()
    and (
      public.is_staff()
      or client_id = auth.uid()
    )
  );

grant select, insert on public.messages to authenticated;
