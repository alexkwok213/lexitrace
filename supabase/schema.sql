-- LexiTrace (词迹) - Supabase Postgres Schema with strict per-user RLS
-- Applied as migration `create_lexitrace_tables_and_rls`.
-- AI settings & local CLI configuration remain local-only by design.

create table if not exists public.documents (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  title text not null,
  subtitle text,
  author text,
  source_url text,
  kind text not null default 'article' check (kind in ('article', 'ai_note')),
  status text not null default 'unread' check (status in ('unread', 'reading', 'done')),
  bookmarked boolean not null default false,
  tags text[] not null default '{}',
  paragraphs jsonb not null default '[]'::jsonb,
  summary text,
  study_guide jsonb,
  meta jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_documents_user_order
  on public.documents (user_id, sort_order, updated_at desc);

create table if not exists public.vocab_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  word text not null,
  lemma text not null,
  phonetic text,
  pos text,
  meaning text not null,
  collocations text[] not null default '{}',
  personal_note text,
  bookmarked boolean not null default false,
  status text not null default 'new' check (status in ('new', 'learning', 'mastered')),
  srs_stage integer not null default 0,
  next_review_at timestamptz not null default now(),
  review_count integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, lemma)
);

create index if not exists idx_vocab_cards_user_review
  on public.vocab_cards (user_id, next_review_at);

create table if not exists public.highlights (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  document_id text not null,
  type text not null check (type in ('word', 'sentence')),
  selected_text text not null,
  lemma text,
  context_sentence text not null,
  paragraph_index integer not null,
  start_offset integer not null,
  end_offset integer not null,
  translation text,
  grammar_note text,
  phrase text,
  phrase_meaning text,
  explain_note text,
  user_note text,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, document_id)
    references public.documents(user_id, id) on delete cascade
);

create index if not exists idx_highlights_user_doc
  on public.highlights (user_id, document_id);

create index if not exists idx_highlights_user_lemma
  on public.highlights (user_id, lemma)
  where lemma is not null;

create table if not exists public.concepts (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  document_id text,
  title text not null,
  english_term text,
  summary text not null,
  example text,
  related_words text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, document_id)
    references public.documents(user_id, id) on delete set null (document_id)
);

create index if not exists idx_concepts_user_doc
  on public.concepts (user_id, document_id)
  where document_id is not null;

create table if not exists public.cornell_notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  document_id text not null,
  cues jsonb not null default '[]'::jsonb,
  summary text not null default '',
  retelling text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, document_id),
  foreign key (user_id, document_id)
    references public.documents(user_id, id) on delete cascade
);

create table if not exists public.chat_messages (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  document_id text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  quote text,
  skill_name text,
  elapsed_ms integer,
  engine_used text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, document_id)
    references public.documents(user_id, id) on delete cascade
);

create index if not exists idx_chat_messages_user_doc_order
  on public.chat_messages (user_id, document_id, sort_order);

create table if not exists public.lookup_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  mode text not null check (mode in ('word', 'sentence')),
  source text check (source in ('ai', 'dict')),
  document_id text not null,
  selected_text text not null,
  lemma text,
  phonetic text,
  pos text,
  translation text not null,
  grammar_note text,
  phrase text,
  phrase_meaning text,
  synonyms text[] not null default '{}',
  collocations text[] not null default '{}',
  explain_text text,
  context_sentence text not null,
  paragraph_index integer not null,
  start_offset integer not null,
  end_offset integer not null,
  used_mock boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_lookup_history_user_created
  on public.lookup_history (user_id, created_at desc);

create index if not exists idx_lookup_history_user_doc
  on public.lookup_history (user_id, document_id);

create table if not exists public.reading_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id text not null,
  last_paragraph_index integer not null default 0,
  max_paragraph_index integer not null default 0,
  progress_percent integer not null default 0,
  total_reading_seconds integer not null default 0,
  last_read_at timestamptz not null default now(),
  open_count integer not null default 0,
  primary key (user_id, document_id),
  foreign key (user_id, document_id)
    references public.documents(user_id, id) on delete cascade
);

create table if not exists public.custom_skills (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  name text not null,
  short_desc text not null default '',
  prompt text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_custom_skills_user_order
  on public.custom_skills (user_id, sort_order);

alter table public.documents enable row level security;
alter table public.vocab_cards enable row level security;
alter table public.highlights enable row level security;
alter table public.concepts enable row level security;
alter table public.cornell_notes enable row level security;
alter table public.chat_messages enable row level security;
alter table public.lookup_history enable row level security;
alter table public.reading_progress enable row level security;
alter table public.custom_skills enable row level security;

create policy documents_select_own on public.documents for select to authenticated using ((select auth.uid()) = user_id);
create policy documents_insert_own on public.documents for insert to authenticated with check ((select auth.uid()) = user_id);
create policy documents_update_own on public.documents for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy documents_delete_own on public.documents for delete to authenticated using ((select auth.uid()) = user_id);

create policy vocab_cards_select_own on public.vocab_cards for select to authenticated using ((select auth.uid()) = user_id);
create policy vocab_cards_insert_own on public.vocab_cards for insert to authenticated with check ((select auth.uid()) = user_id);
create policy vocab_cards_update_own on public.vocab_cards for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy vocab_cards_delete_own on public.vocab_cards for delete to authenticated using ((select auth.uid()) = user_id);

create policy highlights_select_own on public.highlights for select to authenticated using ((select auth.uid()) = user_id);
create policy highlights_insert_own on public.highlights for insert to authenticated with check ((select auth.uid()) = user_id);
create policy highlights_update_own on public.highlights for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy highlights_delete_own on public.highlights for delete to authenticated using ((select auth.uid()) = user_id);

create policy concepts_select_own on public.concepts for select to authenticated using ((select auth.uid()) = user_id);
create policy concepts_insert_own on public.concepts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy concepts_update_own on public.concepts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy concepts_delete_own on public.concepts for delete to authenticated using ((select auth.uid()) = user_id);

create policy cornell_notes_select_own on public.cornell_notes for select to authenticated using ((select auth.uid()) = user_id);
create policy cornell_notes_insert_own on public.cornell_notes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy cornell_notes_update_own on public.cornell_notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy cornell_notes_delete_own on public.cornell_notes for delete to authenticated using ((select auth.uid()) = user_id);

create policy chat_messages_select_own on public.chat_messages for select to authenticated using ((select auth.uid()) = user_id);
create policy chat_messages_insert_own on public.chat_messages for insert to authenticated with check ((select auth.uid()) = user_id);
create policy chat_messages_update_own on public.chat_messages for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy chat_messages_delete_own on public.chat_messages for delete to authenticated using ((select auth.uid()) = user_id);

create policy lookup_history_select_own on public.lookup_history for select to authenticated using ((select auth.uid()) = user_id);
create policy lookup_history_insert_own on public.lookup_history for insert to authenticated with check ((select auth.uid()) = user_id);
create policy lookup_history_update_own on public.lookup_history for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy lookup_history_delete_own on public.lookup_history for delete to authenticated using ((select auth.uid()) = user_id);

create policy reading_progress_select_own on public.reading_progress for select to authenticated using ((select auth.uid()) = user_id);
create policy reading_progress_insert_own on public.reading_progress for insert to authenticated with check ((select auth.uid()) = user_id);
create policy reading_progress_update_own on public.reading_progress for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy reading_progress_delete_own on public.reading_progress for delete to authenticated using ((select auth.uid()) = user_id);

create policy custom_skills_select_own on public.custom_skills for select to authenticated using ((select auth.uid()) = user_id);
create policy custom_skills_insert_own on public.custom_skills for insert to authenticated with check ((select auth.uid()) = user_id);
create policy custom_skills_update_own on public.custom_skills for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy custom_skills_delete_own on public.custom_skills for delete to authenticated using ((select auth.uid()) = user_id);

-- 用户名注册与登录支持：请额外执行 supabase/migrations/202612250001_username_profiles.sql
