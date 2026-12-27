# LexiTrace Reader Experience Redesign & Oxford Popover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unify LexiTrace's reading popovers into one spacious Oxford-first `ReaderPopover`, eliminate all 4-way overlay collisions and broken underlines, fix HKOUP data/phonetics/saving bugs, and clean up redundant or contradictory reader UI controls.

**Architecture:** Extract pure, unit-testable domain logic into `src/lib/paragraph-spans.ts` (two-layer highlight + word-token slicing) and `src/lib/oxford-ui.ts` (edition pill metadata, POS grouping, vocab payload extraction), extract the unified floating popover into `src/components/ReaderPopover.tsx`, upgrade `OxfordEntryPanel.tsx` and `ReaderSpeech.tsx`, fix HKOUP/API/page highlight contracts, and remove dead overlapping surfaces (`editingHlId`, `expandedInPara`, `ReaderChanges mode="comment"`) from `ReaderView.tsx`.

**Tech Stack:** Next.js 15 (React 19), TypeScript 5.8, Tailwind CSS v4, `js-mdict`, `parse5`, `lucide-react`, `node:test` (`node --import ./tests/ts-resolve.mjs --test`).

**Spec:** [docs/superpowers/specs/2026-12-27-reader-experience-redesign.md](../specs/2026-12-27-reader-experience-redesign.md)

## Global Constraints

- Preserve existing Supabase tables and `HighlightItem` / `DocumentMeta.highlightMarks` / `WordCard` schema with full backwards compatibility (no DB migration).
- Keep HKOUP server-side owner-only (`HKOUP_OWNER_ID`) 403 isolation and `MemoryMax=800M` budget intact; do not leak any Oxford entry or media to guests/other accounts.
- Never import `node:path` or `js-mdict` into client components (`src/lib/hkoup.ts` stays server-only; client-safe Oxford helpers live in `src/lib/oxford-ui.ts`).
- Test runner command: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts` (must pass 100% with 0 failures before completion).
- Production build verification: `npx tsc --noEmit && npm run build`.
- All UI terminology for user notes must be unified as **「批注」** (no mixing "评论" / "批注").

## Review Focus

1. **Overlapping sentence highlight + saved vocab word**: Clicking a saved vocab word inside a colored sentence must still render the sentence highlight without punching a hole in the background AND open the word dictionary popover with covering-sentence edit access (`Task 2` & `Task 6`).
2. **Oxford-only entry with no ECDICT hit and no Chinese meaning (e.g., OCD/OAD English-only sense)**: Saving to vocab must produce a non-empty English fallback meaning and Oxford IPA phonetic instead of empty string `""` (`Task 1` & `Task 3`).
3. **Headword with digits or punctuation (`3D`, `a.m.`)**: Switching Oxford editions or expanding full senses must not 404 due to destructive regex stripping (`Task 1`).
4. **Quote paragraph (`"> ..."`) with highlights**: Stripping the visual `"> "` prefix must preserve exact character `startOffset`/`endOffset` alignment with `activeDoc.paragraphs[idx]` so selection, highlights, and edits never shift by 2 chars (`Task 2`).
5. **Rapid consecutive word taps + AI race & audio conflict**: Tapping word A then immediately tapping word B must discard word A's late AI response; clicking Oxford audio or `speakOnce` during article speech must preserve reading progress without double-track overlap (`Task 5` & `Task 6`).

---

### Task 1: HKOUP IPA Phonetics, POS Summary, & Dictionary API Contract Fixes

**Files:**
- Modify: `src/lib/hkoup.ts`
- Modify: `src/app/api/dictionary/route.ts`
- Modify: `tests/hkoup.test.ts`

**Interfaces:**
- Produces in `src/lib/hkoup.ts`:
  - `export interface OxfordEntry` extended with `brPhonetic?: string; amPhonetic?: string; posSummary?: string;`
  - `export function parseEdition(html: string, edition?: string, word?: string)` returning `{ audio, images, senses, brPhonetic, amPhonetic, posSummary }`
  - `export function lookupHkoup(candidates: string[], edition?: string): OxfordEntry | null` returning up to 4 initial senses (1 example each) when `edition` is omitted, plus `brPhonetic`, `amPhonetic`, `posSummary`
- Produces in `src/app/api/dictionary/route.ts`:
  - `export function buildDictionaryResponse(word: string, oxford: OxfordEntry | null, builtin: LocalDictResult | null)` (pure helper exported or kept testable) where Oxford fields take precedence over `builtin`, while `builtin` fills missing `brPhonetic`/`amPhonetic`/`posSummary`/`oxford3000`/`collinsStars`/`examTags`.

- [ ] **Step 1: Write failing tests in `tests/hkoup.test.ts`**

Add tests asserting:
1. `parseEdition` extracts UK (`t-brelabel`) and US (`t-namelabel`) IPA phonetics even when `t-phon` has nested child elements (like `algorithm`/`entrepreneur`), formatted as `/.../`, and computes deduped `posSummary`.
2. Real HKOUP lookup for `past` returns `brPhonetic: "/pɑːst/"` and `amPhonetic: "/pæst/"`; `algorithm` returns non-truncated `/ˈælɡərɪðəm/`-style IPA; `a.m.` lookup with `edition` succeeds (no 404 from stripping dots); default `lookupHkoup(["run"])` returns up to 4 senses with `more === true`.
3. Response merge logic: when both `oxford` and `builtin` exist, `matchedWord`, `chineseMeanings`, `brPhonetic`, and `amPhonetic` prefer `oxford`, while `oxford3000`/`collinsStars`/`examTags` are preserved from `builtin`, and when `oxford` lacks `zh` meanings `chineseMeanings` falls back gracefully.

- [ ] **Step 2: Run `tests/hkoup.test.ts` to verify new tests fail**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/hkoup.test.ts`
Expected: FAIL on missing `brPhonetic`/`amPhonetic`/`posSummary` and merge helper.

- [ ] **Step 3: Implement phonetic/POS extraction in `src/lib/hkoup.ts` and fix `src/app/api/dictionary/route.ts`**

- In `src/lib/hkoup.ts`:
  - Add `brPhonetic?: string; amPhonetic?: string; posSummary?: string;` to `OxfordEntry`.
  - In `parseEdition`, inspect `t-pron-g-blk` / `t-pron-g` elements (before first sense or first occurrence): detect UK (`t-brelabel` or `t-audio-gb`) vs US (`t-namelabel` or `t-audio-us`), extract full text of `t-phon` via `plain()`, normalize to `/.../` (avoiding double slashes), and collect unique normalized POS labels from `senses` into `posSummary` (up to 3 labels joined by ` · `).
  - In `lookupHkoup`, raise initial unexpanded limit from `2` to `4` senses (`senses.slice(0, 4).map(s => ({ ...s, examples: s.examples.slice(0, 1) }))`) and adjust `more` accordingly (`senses.length > 4 || ...`).
- In `src/app/api/dictionary/route.ts`:
  - Put `word` (raw trimmed string) first in the `lookupHkoup` candidate array alongside `clean` and `generateLookupCandidates(clean)` so `a.m.` and `3D` never lose punctuation/digits on edition switching.
  - Spread `...builtin` BEFORE Oxford fields so `matchedWord: oxford.word`, `chineseMeanings` (from Oxford `zh` if non-empty else `builtin?.chineseMeanings`), `brPhonetic: oxford.brPhonetic || builtin?.brPhonetic`, `amPhonetic: oxford.amPhonetic || builtin?.amPhonetic`, `posSummary: oxford.posSummary || builtin?.posSummary`, `source: "hkoup"`, `sourceLabel: "牛津英汉双解"`, and `oxford` always win.

- [ ] **Step 4: Run `tests/hkoup.test.ts` and full test suite**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`
Expected: PASS (0 failures).

---

### Task 2: Word-Boundary Anchors, Two-Layer Paragraph Span Engine, & Underline Styling

**Files:**
- Modify: `src/lib/anchors.ts`
- Create: `src/lib/paragraph-spans.ts`
- Modify: `src/lib/highlight-marks.ts`
- Create: `tests/paragraph-spans.test.ts`
- Modify: `tests/annotation-marks.test.ts`

**Interfaces:**
- Modifies `src/lib/anchors.ts`:
  - `resolveHighlightSpan(paragraph, highlight)` enforces non-alphanumeric boundaries around fallback matches when `target` starts/ends with `[A-Za-z0-9]`.
- Produces in `src/lib/paragraph-spans.ts`:
  - `export interface ParagraphWordToken { text: string; start: number; end: number; isWord: boolean; cleanWord: string; wordHighlight?: HighlightItem; bold?: boolean; italic?: boolean; }`
  - `export interface ParagraphOuterSegment { start: number; end: number; sentenceHighlight?: HighlightItem; mark?: HighlightMark; isEndOfNotedSentence: boolean; tokens: ParagraphWordToken[]; }`
  - `export function buildParagraphSegments(paragraph: string, opts: { sentenceHighlights: HighlightItem[]; wordHighlights: HighlightItem[]; inlineStyles?: InlineStyleSpan[]; highlightMarks?: Record<string, HighlightMark>; stripQuotePrefix?: boolean; showMarks?: boolean }): ParagraphOuterSegment[]`
  - `export function normalizeMicroDragSelection(paragraph: string, startOffset: number, endOffset: number): { kind: "ignore" | "word" | "range"; startOffset: number; endOffset: number; text: string }`
- Modifies `src/lib/highlight-marks.ts`:
  - `getMarkSpanVisual` returns `textDecorationLine: "underline"`, `textDecorationThickness: "2px"`, `textUnderlineOffset: "4px"`, `textDecorationSkipInk: "none"` for `"underline"`, and includes `textDecorationSkipInk: "none"` for `"wavy"`.

- [ ] **Step 1: Write failing tests in `tests/paragraph-spans.test.ts` and `tests/annotation-marks.test.ts`**

Assert:
1. `resolveHighlightSpan("running an experiment today", { startOffset: 0, endOffset: 0, selectedText: "ex" })` returns `{ start: 0, end: 0 }` (must NOT match inside `experiment`), while exact standalone `"ex"` in `"my ex called"` matches `{ start: 3, end: 5 }`.
2. `buildParagraphSegments`:
   - A colored sentence containing a saved vocab word (`wordHighlight`) keeps the outer `sentenceHighlight` unbroken across the entire sentence AND nests the inner `wordHighlight` token inside it (no hole punched in sentence background, all words inside remain `isWord: true` tappable tokens).
   - An `inlineStyles` boundary falling mid-word (e.g., bold from offset 0..2 inside `"experiment"`) does NOT split `"experiment"` into `"ex"` + `"periment"` tokens.
   - `stripQuotePrefix: true` on `"> Over the past five months"` omits `"> "` from rendered token text while every token's `start`/`end` remains offset against the original paragraph string (`"Over"` starts at `2`, not `0`).
   - `isEndOfNotedSentence` is `true` only on the final segment of a `sentenceHighlight` with a non-empty `userNote`, and `false` when `showMarks === false`.
3. `normalizeMicroDragSelection`: dragging `"ex"` inside `"experiment"` (length <= 2 with letters on both sides or inside one word) snaps to full word `"experiment"` (`kind: "word"`), while dragging `"in"` as a standalone word returns `kind: "word"` `"in"`, and dragging `"past five"` returns `kind: "range"`.
4. `getMarkSpanVisual({ style: "underline", color: "#ff9f0a" }, "#ffffff", "#1d1d1f")` uses `textDecorationLine: "underline"` and `textDecorationSkipInk: "none"` (not `borderBottom`).

- [ ] **Step 2: Run tests to verify failure**

Run: `node --import ./tests/ts-resolve.mjs --test tests/paragraph-spans.test.ts tests/annotation-marks.test.ts`
Expected: FAIL (`paragraph-spans.ts` missing, `anchors.ts` matches inside `experiment`, `highlight-marks.ts` uses `borderBottom`).

- [ ] **Step 3: Implement `anchors.ts`, `paragraph-spans.ts`, and `highlight-marks.ts`**

- Update `resolveHighlightSpan` in `src/lib/anchors.ts` to filter fallback `positions` by word boundary (`isWordChar = /[A-Za-z0-9]/`) when `needle` starts/ends with a word char.
- Create `src/lib/paragraph-spans.ts` implementing `buildParagraphSegments` and `normalizeMicroDragSelection`:
  - Resolve `sentenceHighlights` into outer Layer 1 intervals (from `visibleStart = stripQuotePrefix && paragraph.startsWith("> ") ? 2 : 0` to `paragraph.length`), picking primary covering sentence per slice (marked over unmarked, then latest created).
  - Inside each outer slice, tokenize English words `/([A-Za-z][A-Za-z'-]*)/g` FIRST so words are never broken by `inlineStyles`, attach `wordHighlight` by span intersection, and compute `bold`/`italic` from overlapping `inlineStyles` (majority/any overlap on the word token).
  - Mark `isEndOfNotedSentence` on the last outer segment of each sentence highlight that has `userNote?.trim()`.
- Update `src/lib/highlight-marks.ts` for consistent `text-decoration-skip-ink: none` underline & wavy visuals.

- [ ] **Step 4: Run tests to verify pass**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`
Expected: PASS (0 failures).

---

### Task 3: Client-Safe Oxford UI Helpers & Upgraded `OxfordEntryPanel.tsx`

**Files:**
- Create: `src/lib/oxford-ui.ts`
- Modify: `src/components/OxfordEntryPanel.tsx`
- Create: `tests/oxford-ui.test.ts`

**Interfaces:**
- Produces in `src/lib/oxford-ui.ts`:
  - `export const OXFORD_EDITION_LABELS: Record<string, { short: string; full: string }>`
  - `export interface GroupedSenseBlock { label: string; items: { index: number; sense: OxfordEntry["senses"][number] }[] }`
  - `export function groupSensesByLabel(senses: OxfordEntry["senses"]): GroupedSenseBlock[]`
  - `export function extractOxfordVocabFields(oxford: OxfordEntry | null | undefined, builtin: LocalDictResult | null | undefined, fallbackWord: string): { matchedWord: string; meaning: string; phonetic?: string; pos?: string }`
  - `export function oxfordMediaUrl(key: string): string`
  - `export function oxfordAudioAccent(key: string): "美" | "英" | ""`
- Produces in `src/components/OxfordEntryPanel.tsx`:
  - `export function OxfordEntryPanel(props: { entry: OxfordEntry; isDark?: boolean; playingKey: string; onPlayAudio: (key: string) => void; onEntryChange: (next: OxfordEntry) => void; initialEntry: OxfordEntry })` (controlled audio playback + controlled/synced entry + horizontal scrollable pill edition switcher + POS-grouped senses + image lightbox/zoom).

- [ ] **Step 1: Write failing tests in `tests/oxford-ui.test.ts`**

Assert:
1. `groupSensesByLabel` merges consecutive senses sharing `"ADJECTIVE"` into one group while preserving 1-based display indices and keeping distinct labels separate.
2. `extractOxfordVocabFields`:
   - Prefers `oxford.senses` Chinese meanings joined concisely over `builtin.chineseMeanings`.
   - When `builtin` is `null` and `oxford.senses` has only English (`zh: ""`, `en: "time before the present"`), falls back to English meaning (never returns `""`).
   - Prefers `oxford.brPhonetic` / `oxford.amPhonetic` and `oxford.posSummary`, falling back to `builtin`.
   - Reflects switched edition (e.g. `OBED` entry passed in returns `OBED` meaning).

- [ ] **Step 2: Run `tests/oxford-ui.test.ts` to verify failure**

Run: `node --import ./tests/ts-resolve.mjs --test tests/oxford-ui.test.ts`
Expected: FAIL (`oxford-ui.ts` not found).

- [ ] **Step 3: Implement `src/lib/oxford-ui.ts` and upgrade `src/components/OxfordEntryPanel.tsx`**

- Implement `src/lib/oxford-ui.ts` with zero Node-only imports (only `import type { OxfordEntry } from "./hkoup"` and `import type { LocalDictResult } from "./local-dictionary"`).
- Rewrite `src/components/OxfordEntryPanel.tsx`:
  - Replace `<select>` with horizontal scrollable rounded pill bar (`overflow-x-auto no-scrollbar`) showing `OXFORD_EDITION_LABELS[ed]?.short || ed` with `title={full}` and active `#0071E3` pill highlight.
  - Render senses grouped via `groupSensesByLabel(entry.senses)` with a subtle POS/label pill header above each group instead of repeating the label on every line.
  - Delegate audio playback to `onPlayAudio(key)` + `playingKey` passed from `ReaderPopover` so headword UK/US audio and example audio share one coordinated audio player (no double-playing).
  - Keep compact image preview (expandable in place) and clean "展开全部释义与例句" / "返回简明词条" toggle; call `onEntryChange(next)` whenever edition loads or toggles back to `initialEntry`.

- [ ] **Step 4: Run tests to verify pass**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`
Expected: PASS (0 failures).

---

### Task 4: Unified `ReaderPopover.tsx` (Option 1 Spacious Layout + Merged Mark & Note Controls)

**Files:**
- Create: `src/components/ReaderPopover.tsx`

**Interfaces:**
- Consumes: `OxfordEntryPanel` (`Task 3`), `oxfordMediaUrl`, `oxfordAudioAccent` (`Task 3`), `MARK_COLORS`, `MARK_STYLE_OPTIONS`, `markStyleLabel` (`src/lib/highlight-marks.ts`).
- Produces: `export function ReaderPopover(props: ReaderPopoverProps)` and `export interface ReaderPopoverProps` encapsulating:
  - Fixed dimensions: `width: min(432px, calc(100vw - 24px))`, `max-h-[min(560px,calc(100vh-96px))]`.
  - Built-in `ResizeObserver` clamping `top` between `58px` and `window.innerHeight - 62 - height` whenever content height changes; consistent `12px` horizontal drag/clamp padding using actual `offsetWidth`.
  - Single-row draggable top bar: segmented `词典 | 语境 | 讲解` + compact icon buttons (`笔刷标色`, `批注`, `编辑原文`, `从这里读`, `关闭 X`).
  - Contextual single-row Mark Strip (6 colors + 4 styles + delete mark when `activeHighlight` exists), auto-shown when `activeHighlight` exists or brush toggled.
  - Covering-sentence banner (when `coveringSentenceHighlight` exists in word mode): color dot + snippet + "编辑此句标注" button switching popup to sentence mode bound to that highlight.
  - Unified inline **「批注」** editor (textarea, `Cmd/Ctrl+Enter` save, explicit 保存/清空按钮, auto-save dirty note on close/unmount).
  - Fixed headword block: matched headword + UK/US IPA (`brPhonetic`/`amPhonetic`) + POS + **Oxford UK/US real audio buttons** when Oxford audio exists (no duplicate browser TTS; single browser TTS button only when no Oxford audio).
  - Coordinated HTML5 `Audio` player inside `ReaderPopover` calling `onPauseArticleSpeech()` before play and exposing `stopAudioRef` so starting article speech stops Oxford playback.
  - Hides `▸ 内置词典 · ECDICT` whenever `oxford` is present; keeps full ECDICT/MDX fallback when `oxford` is absent (for guests or rare unindexed words).
  - Clean footer: Word mode -> `加入单词本` / `已在单词本 · 记录此语境` + `提问`; Sentence mode -> `收藏句子` / `已保存标注` + `提问`.

- [ ] **Step 1: Implement `src/components/ReaderPopover.tsx`**

Build `ReaderPopover.tsx` cleanly per the spec & interface contract above, supporting both light and dark surfaces (`isDark`), with accessible labels (`aria-label`, `aria-pressed`) and zero native `<select>`.

- [ ] **Step 2: Type-check `ReaderPopover.tsx`**

Run: `npx tsc --noEmit`
Expected: PASS (or only expected unused prop errors until Task 6 wires `ReaderView.tsx`).

---

### Task 5: Audio Checkpoint Coordination, `page.tsx` Highlight Contract, & `ReaderChanges.tsx`

**Files:**
- Modify: `src/components/ReaderSpeech.tsx`
- Modify: `src/app/app/page.tsx`
- Modify: `src/components/ReaderChanges.tsx`
- Modify: `tests/reader-upgrade.test.ts`

**Interfaces:**
- Modifies `src/components/ReaderSpeech.tsx`:
  - `useReaderSpeech(paragraphs, notice, options?: { onStartPlayback?: () => void })`
  - Returns `{ controls, playingParaIdx, status, stopAudio, pauseForClip, speakOnce, play, toggleAudioPlay }`
  - `pauseForClip()`: if `status === "playing"`, calls `speechSynthesis.pause()` and sets `status = "paused"` without clearing progress.
  - `speakOnce(text)`: if `status === "playing"` or `paused`, records current sentence checkpoint `(paragraphIndex, sentenceStartOffset)` (if not already checkpointed), cancels queue, sets `status = "paused"` (preserving checkpoint), then speaks `text` cleanly; clicking `toggleAudioPlay` resumes from checkpoint (or `speechSynthesis.resume()` if paused via `pauseForClip`).
  - Calling `play(...)` or resuming article playback invokes `options?.onStartPlayback?.()` to stop any Oxford MP3 clip.
  - Fix `<select><option>` dark-mode contrast in the voice settings dialog.
- Modifies `src/app/app/page.tsx`:
  - `handleCreateStyledHighlight(payload: { ...; explainNote?: string }, mark?: HighlightMark | null): string`:
    - `mark === undefined`: keep existing `highlightMarks[resolvedId]` untouched.
    - `mark === null`: omit/delete `highlightMarks[resolvedId]` (plain saved sentence).
    - `mark = { style, color }`: set/update `highlightMarks[resolvedId]`.
    - Persist `explainNote` when `payload.explainNote !== undefined`.
- Modifies `src/components/ReaderChanges.tsx`:
  - Remove `"comment"` mode from `ReaderAction` union (`mode: "history" | "edit"` only) and remove unused `comment` prop.

- [ ] **Step 1: Add failing pure-helper test in `tests/reader-upgrade.test.ts` for highlight mark update semantics**

Extract/test a tiny pure helper (or test `applyMarkChange` semantics for `undefined` vs `null` vs `HighlightMark`) verifying `mark === undefined` preserves an existing color mark while updating `userNote`/`explainNote`, `mark === null` clears it, and `mark = { style, color }` replaces it.

- [ ] **Step 2: Run `tests/reader-upgrade.test.ts` to verify failure**

Run: `node --import ./tests/ts-resolve.mjs --test tests/reader-upgrade.test.ts`
Expected: FAIL until helper/update is implemented.

- [ ] **Step 3: Implement `ReaderSpeech.tsx`, `src/app/app/page.tsx`, and `ReaderChanges.tsx`**

- Update `src/components/ReaderSpeech.tsx` with `currentCheckpointRef`, `resumeCheckpointRef`, `pauseForClip`, checkpoint-preserving `speakOnce`, `onStartPlayback`, and readable dark `<option>` styles.
- Update `src/app/app/page.tsx` `handleCreateStyledHighlight` signature to accept `explainNote?: string` and `mark?: HighlightMark | null` (preserving existing mark when `mark === undefined`), and update `ReaderViewProps` type if passed down.
- Simplify `src/components/ReaderChanges.tsx` to `history` & `edit` modes only.

- [ ] **Step 4: Run tests**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`
Expected: PASS.

---

### Task 6: Wire `ReaderView.tsx` & `globals.css` (Unified Popover, Remove Overlapping UI, Fix All Remaining Bugs)

**Files:**
- Modify: `src/components/ReaderView.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: `buildParagraphSegments`, `normalizeMicroDragSelection` (`Task 2`), `extractOxfordVocabFields` (`Task 3`), `ReaderPopover` (`Task 4`), `pauseForClip` / `onStartPlayback` (`Task 5`), updated `onCreateStyledHighlight` (`Task 5`).

- [ ] **Step 1: Refactor `ReaderView.tsx` state, handlers, and rendering**

Apply every spec item cleanly:
1. **State cleanup & persistence**:
   - Remove `editingHlId`, `editingAnchor`, `editingMenuPos`, `noteDraft`, `noteEditorOpen`, `expandedHighlightIds`, `analyzingHlId`, `clampedTop`, `dragPos` (moved into `ReaderPopover`).
   - Add `activeHighlightId?: string` and `coveringHighlightId?: string` and `openNoteOnStart?: boolean` and `openMarksOnStart?: boolean` to `SelectionPopupState`, plus `activeOxfordEntry` synced from `ReaderPopover`/`OxfordEntryPanel`.
   - Persist `tapLookupEnabled` and `showMarks` to `localStorage` (`lexitrace.tapLookupEnabled`, `lexitrace.showMarks`).
2. **Paragraph rendering (`buildParagraphSegments`)**:
   - Render Layer 1 outer sentence mark spans + Layer 2 inner word tokens (so words inside colored sentences stay clickable, saved vocab words don't punch holes in colored sentences, quote `> ` is stripped cleanly without offset drift, and noted spans show a tiny clickable `MessageSquareText` badge at the end when `showMarks` is true).
   - Decouple `tapLookupEnabled` from hiding `.looked-up-word` dots (when `tapLookupEnabled === false`, keep `.looked-up-word` dots if `showMarks` is true, just disable single-tap open).
   - Remove the entire `expandedInPara` inline gray card block below paragraphs!
3. **Click & drag handlers**:
   - Clicking any word (unmarked, saved vocab, single-word highlight, or word inside a colored sentence) opens unified `ReaderPopover` in `mode: "word"`, `sourceTab: "dict"`, binding `activeHighlightId` if a highlight matches that word, or `coveringHighlightId` if inside a multi-word colored sentence.
   - Clicking a non-word area of a colored sentence or its end note badge opens unified `ReaderPopover` in `mode: "sentence"` bound to `activeHighlightId` (with `openNoteOnStart` if clicked note badge).
   - `handleParagraphMouseUp` uses `normalizeMicroDragSelection` to guard against sub-word micro-drags.
   - Bottom `vocabDrawerOpen` only opens from the footer "生词 N" button.
4. **Dictionary, AI race guards, and save handlers**:
   - `runLocalDictLookup`: check `if (!res.ok) throw new Error(...)`.
   - `runAILookup` & `runAIExplain`: guard with `lookupSeqRef` + current selection check before updating `popup`; when `popup.activeHighlightId` is bound, auto-persist generated `translation` / `grammarNote` / `explainNote` via `onCreateStyledHighlight(..., undefined)` (preserving mark color!).
   - `handleSaveAsWord`: use `extractOxfordVocabFields(activeOxfordEntry ?? popup.dictResult?.oxford, popup.dictResult, ...)`; when saving AI phrase (`activeCardTab === "phrase"`), resolve real phrase offsets via `resolveHighlightSpan`; fix `popupAlreadyInVocab` to check active phrase lemma when in phrase tab.
   - `handleDeleteHighlightWithUndo`: call ONLY `onDeleteHighlight(hl.id)` (remove redundant `onUpdateHighlightMark(docId, hl.id, null)` double sync).
5. **Overlays, Z-index, Escape, Sidebar, Guide Mode**:
   - Render `showAppearanceMenu` and `showReaderTools` using fixed/outer-container positioning outside `<header z-20>` stacking context at `z-40`; enforce mutual exclusion between `popup`, `showAppearanceMenu`, and `showReaderTools`.
   - Add `ExternalLink` ("打开原文") to narrow `showReaderTools` menu; fix dark `<select><option>` contrast in header doc switcher.
   - Streamline `Aa` menu (keep clean paper presets + custom color, align legend swatches with actual underline colors).
   - Single layered `Escape` handler closing only the topmost open surface (`lightboxImage` -> `action` -> `popup` -> `showAppearanceMenu/showReaderTools` -> `vocabDrawerOpen`).
   - Stop `deletedUndo` from dismissing on arbitrary outside pointerdown (auto-expire after 8s or manual close button).
   - Fix Marks sidebar (`commentsOnly` / `markColorFilter` symmetry + count includes `commentsOnly`; jump-to-highlight scrolls into view cleanly and opens `ReaderPopover` once settled without 520ms race).
   - Fix `guide` mode: stop duplicate highlight cards under paragraphs, and make "回原文定位 ↑" switch back to `original` mode and open unified popover.
   - Fix Callout `.reader-action` narrow-screen clipping (`-left-9 sm:-left-[52px]` / `-right-9 sm:-right-[52px]` or responsive inset).

- [ ] **Step 2: Update `src/app/globals.css`**

- Add `text-decoration-skip-ink: none;` to `.vocab-underline`, `.sentence-underline`, and `.looked-up-word`.
- Align `.reader-paragraph .looked-up-word:not(:hover)` color with the `Aa` legend (consistent subtle blue dotted underline instead of contradictory gray).
- Fix `.popup-scroll` scrollbar thumb contrast in dark mode (`[data-dark="true"] .popup-scroll` / `.dark-popup-scroll`).
- Replace `.lexi-custom-paper, .lexi-custom-paper * { transition-property: none !important; }` with scoped `.lexi-custom-paper { transition: none; }` so paper color changes don't flash while preserving button/popover animations inside.
- Add `.no-scrollbar` utility for horizontal Oxford edition pill bar.

- [ ] **Step 3: Type-check and fix any compile issues**

Run: `npx tsc --noEmit`
Expected: PASS (0 errors).

---

### Task 7: Full Verification (Unit Tests, Production Build, & Pre-Deploy Summary)

**Files:**
- Verify all modified/created files via `git status` and `git diff --stat`.

- [ ] **Step 1: Run full unit test suite with real HKOUP dictionary**

Run: `HKOUP_DIR="$HOME/Downloads/HKOUP/MP3" node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`
Expected: All tests pass (0 fail, 0 skipped).

- [ ] **Step 2: Run TypeScript type check and Next.js production build**

Run: `npx tsc --noEmit && npm run build`
Expected: Exit code 0, clean `.next/standalone` production build.

- [ ] **Step 3: Prepare clean diff summary and deployment commands for user confirmation**

Do NOT deploy to Aliyun without first showing the diff summary and exact deploy/verify commands per user rules.
