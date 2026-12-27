-- Username + email login support for LexiTrace.
-- Keeps Supabase Auth (email verification & password hashing) intact while mapping a unique username to an account.

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (char_length(username) between 1 and 32),
  username_key text not null unique,
  email text not null,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke insert, delete, truncate, references, trigger on public.profiles from anon, authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (username, username_key, updated_at) on public.profiles to authenticated;

-- Exact-match lookup for login only; does not expose a list of usernames/emails.
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean text;
  found_email text;
begin
  clean := lower(trim(coalesce(p_identifier, '')));
  if clean = '' or position('@' in clean) > 0 then
    return null;
  end if;
  select p.email into found_email
  from public.profiles p
  where p.username_key = clean
  limit 1;
  return found_email;
end;
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

create or replace function public.is_username_available(p_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean text;
begin
  clean := lower(trim(coalesce(p_username, '')));
  if char_length(clean) < 2 or char_length(clean) > 32 then
    return false;
  end if;
  return not exists (select 1 from public.profiles where username_key = clean);
end;
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Keeps profiles in sync from auth.users (works even when email confirmation is required and no session exists yet).
create or replace function public.handle_user_profile_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_name text;
  base_name text;
  candidate text;
  suffix int;
  inserted boolean;
begin
  raw_name := nullif(trim(coalesce(NEW.raw_user_meta_data->>'username', '')), '');
  if raw_name is null then
    select p.username into raw_name from public.profiles p where p.user_id = NEW.id;
  end if;
  if raw_name is null or raw_name = '' then
    raw_name := nullif(split_part(coalesce(NEW.email, ''), '@', 1), '');
  end if;
  if raw_name is null or raw_name = '' then
    raw_name := 'user';
  end if;

  base_name := left(raw_name, 32);
  suffix := 1;

  loop
    candidate := base_name;
    if suffix > 1 then
      candidate := left(base_name, greatest(1, 32 - char_length('_' || suffix::text))) || '_' || suffix::text;
    end if;

    while exists (
      select 1 from public.profiles p
      where p.username_key = lower(candidate) and p.user_id <> NEW.id
    ) loop
      suffix := suffix + 1;
      candidate := left(base_name, greatest(1, 32 - char_length('_' || suffix::text))) || '_' || suffix::text;
    end loop;

    inserted := false;
    begin
      insert into public.profiles (user_id, username, username_key, email, updated_at)
      values (NEW.id, candidate, lower(candidate), coalesce(NEW.email, ''), now())
      on conflict (user_id) do update set
        username = excluded.username,
        username_key = excluded.username_key,
        email = excluded.email,
        updated_at = now();
      inserted := true;
    exception when unique_violation then
      suffix := suffix + 1;
    end;

    exit when inserted;
  end loop;

  return NEW;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_user_profile_sync();

drop trigger if exists on_auth_user_updated_profile on auth.users;
create trigger on_auth_user_updated_profile
  after update of email, raw_user_meta_data on auth.users
  for each row execute function public.handle_user_profile_sync();

-- Backfill existing users (deriving username from metadata or email prefix).
do $$
declare
  r record;
  base_name text;
  candidate text;
  suffix int;
begin
  for r in select id, email, raw_user_meta_data from auth.users order by created_at asc loop
    if exists (select 1 from public.profiles p where p.user_id = r.id) then
      update public.profiles set email = coalesce(r.email, '') where user_id = r.id;
      continue;
    end if;
    base_name := left(coalesce(
      nullif(trim(r.raw_user_meta_data->>'username'), ''),
      nullif(split_part(coalesce(r.email, ''), '@', 1), ''),
      'user'
    ), 32);
    candidate := base_name;
    suffix := 1;
    while exists (select 1 from public.profiles p where p.username_key = lower(candidate)) loop
      suffix := suffix + 1;
      candidate := left(base_name, greatest(1, 32 - char_length('_' || suffix::text))) || '_' || suffix::text;
    end loop;
    insert into public.profiles (user_id, username, username_key, email)
    values (r.id, candidate, lower(candidate), coalesce(r.email, ''));
  end loop;
end $$;
