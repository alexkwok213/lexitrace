-- Deletion tombstones prevent stale tabs/devices from resurrecting explicitly deleted
-- documents (or highlights/vocab cards/concepts) when uploading an older full snapshot.
create table if not exists public.sync_tombstones (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id text not null,
  deleted_at timestamptz not null default now(),
  primary key (user_id, entity_type, entity_id)
);

create index if not exists sync_tombstones_user_idx on public.sync_tombstones (user_id, entity_type);

alter table public.sync_tombstones enable row level security;

drop policy if exists "Users manage own sync tombstones" on public.sync_tombstones;
create policy "Users manage own sync tombstones"
  on public.sync_tombstones
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
