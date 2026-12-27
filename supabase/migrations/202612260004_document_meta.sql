alter table public.documents add column if not exists meta jsonb not null default '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.get_knowledge_bundle()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'documents', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, title, subtitle, author, source_url, kind, status, bookmarked, tags, paragraphs, summary, study_guide, meta, sort_order, created_at, updated_at
      FROM public.documents WHERE user_id = uid ORDER BY sort_order ASC, updated_at DESC
    ) t), '[]'::jsonb),
    'vocab_cards', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, word, lemma, phonetic, pos, meaning, collocations, personal_note, bookmarked, status, srs_stage, next_review_at, review_count, created_at
      FROM public.vocab_cards WHERE user_id = uid ORDER BY created_at DESC
    ) t), '[]'::jsonb),
    'highlights', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, document_id, type, selected_text, lemma, context_sentence, paragraph_index, start_offset, end_offset, translation, grammar_note, phrase, phrase_meaning, explain_note, user_note, created_at
      FROM public.highlights WHERE user_id = uid ORDER BY created_at DESC
    ) t), '[]'::jsonb),
    'concepts', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, document_id, title, english_term, summary, example, related_words, created_at
      FROM public.concepts WHERE user_id = uid ORDER BY created_at DESC
    ) t), '[]'::jsonb),
    'cornell_notes', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, document_id, cues, summary, retelling, updated_at
      FROM public.cornell_notes WHERE user_id = uid ORDER BY updated_at DESC
    ) t), '[]'::jsonb),
    'chat_messages', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, document_id, role, content, quote, skill_name, elapsed_ms, engine_used, sort_order, created_at
      FROM public.chat_messages WHERE user_id = uid ORDER BY sort_order ASC, created_at ASC
    ) t), '[]'::jsonb),
    'lookup_history', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, mode, source, document_id, selected_text, lemma, phonetic, pos, translation, grammar_note, phrase, phrase_meaning, synonyms, collocations, explain_text, context_sentence, paragraph_index, start_offset, end_offset, used_mock, created_at
      FROM public.lookup_history WHERE user_id = uid ORDER BY created_at DESC
    ) t), '[]'::jsonb),
    'reading_progress', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, document_id, last_paragraph_index, max_paragraph_index, progress_percent, total_reading_seconds, last_read_at, open_count
      FROM public.reading_progress WHERE user_id = uid
    ) t), '[]'::jsonb),
    'custom_skills', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)) FROM (
      SELECT user_id, id, name, short_desc, prompt, sort_order
      FROM public.custom_skills WHERE user_id = uid ORDER BY sort_order ASC
    ) t), '[]'::jsonb),
    'profile', (
      SELECT pg_catalog.to_jsonb(p) FROM (
        SELECT username FROM public.profiles WHERE user_id = uid LIMIT 1
      ) p
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_knowledge_bundle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_knowledge_bundle() TO authenticated;
