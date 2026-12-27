-- LexiTrace (词迹) - Per-user HTTP AI API Settings with strict RLS
-- Syncs HTTP API provider / api_key / base_url / model across devices & Vercel.
-- Local CLI settings (cli_tool, local binary paths) remain device-local.

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'openai-compatible' check (provider in ('openai-compatible', 'gemini')),
  api_key text not null default '',
  base_url text not null default 'https://api.openai.com/v1',
  model text not null default 'gpt-4o-mini',
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists user_settings_select_own on public.user_settings;
create policy user_settings_select_own
  on public.user_settings for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_settings_insert_own on public.user_settings;
create policy user_settings_insert_own
  on public.user_settings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists user_settings_update_own on public.user_settings;
create policy user_settings_update_own
  on public.user_settings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists user_settings_delete_own on public.user_settings;
create policy user_settings_delete_own
  on public.user_settings for delete
  to authenticated
  using ((select auth.uid()) = user_id);
