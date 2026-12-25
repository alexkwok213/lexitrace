"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, PanelLeftOpen, UploadCloud } from "lucide-react";
import { Sidebar, type NavTab } from "@/components/Sidebar";
import { ReaderView } from "@/components/ReaderView";
import { LibraryView } from "@/components/LibraryView";
import { VocabView } from "@/components/VocabView";
import { SentencesView } from "@/components/SentencesView";
import { ConceptsView, CornellNotesView } from "@/components/ConceptsNotesView";
import { ReviewView } from "@/components/ReviewView";
import { StudyHistoryView } from "@/components/StudyHistoryView";
import { SettingsModal } from "@/components/SettingsModal";
import { CloudSyncModal } from "@/components/CloudSyncModal";
import { isDueForReview } from "@/lib/srs";
import type { LocalDataSummary } from "@/lib/store";
import type {
  AISettings,
  ChatMessage,
  ConceptCard,
  CornellNote,
  DocumentItem,
  HighlightItem,
  JumpTarget,
  KnowledgeState,
  LookupHistoryItem,
  VocabCard,
} from "@/lib/types";

interface StorageMeta {
  storage: "supabase" | "local";
  configured: boolean;
  userEmail: string | null;
  localSummary?: LocalDataSummary;
}

export default function HomePage() {
  const [state, setState] = useState<KnowledgeState | null>(null);
  const [storageMeta, setStorageMeta] = useState<StorageMeta>({
    storage: "local",
    configured: false,
    userEmail: null,
  });
  const [activeTab, setActiveTab] = useState<NavTab>("read");
  const [activeDocId, setActiveDocId] = useState<string>("");
  const [selectedLemma, setSelectedLemma] = useState<string | null>(null);
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showCloudSync, setShowCloudSync] = useState(false);
  const [migratingBanner, setMigratingBanner] = useState(false);
  const [dismissMigrateBanner, setDismissMigrateBanner] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"saved" | "saving" | "error">("saved");

  // Keyboard shortcut Cmd/Ctrl + \ to toggle left sidebar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadState = useCallback(async () => {
    try {
      const r = await fetch("/api/state", { cache: "no-store" });
      if (!r.ok) {
        setSyncStatus("error");
        return;
      }
      const raw = (await r.json()) as KnowledgeState & { _meta?: StorageMeta };
      const { _meta, ...knowledge } = raw;
      setState(knowledge);
      if (_meta) {
        setStorageMeta(_meta);
      }
      if (knowledge.documents.length > 0) {
        setActiveDocId((prev) =>
          knowledge.documents.some((d) => d.id === prev) ? prev : knowledge.documents[0].id
        );
      } else {
        setActiveDocId("");
      }
      setSyncStatus("saved");
    } catch {
      setSyncStatus("error");
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const stateRef = useRef<KnowledgeState | null>(null);
  stateRef.current = state;

  const persistState = useCallback((next: KnowledgeState) => {
    setState(next);
    stateRef.current = next;
    setSyncStatus("saving");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        setSyncStatus(res.ok ? "saved" : "error");
      } catch {
        setSyncStatus("error");
      }
    }, 350);
  }, []);

  const updateReadingProgress = useCallback(
    (
      docId: string,
      payload: {
        paragraphIndex?: number;
        addSeconds?: number;
        bumpOpen?: boolean;
        totalParagraphs: number;
      }
    ) => {
      const curr = stateRef.current;
      if (!curr) return;
      const prev = curr.readingProgress[docId];
      const total = Math.max(1, payload.totalParagraphs);
      const lastParagraphIndex =
        payload.paragraphIndex !== undefined
          ? payload.paragraphIndex
          : prev?.lastParagraphIndex ?? 0;
      const maxParagraphIndex = Math.max(prev?.maxParagraphIndex ?? 0, lastParagraphIndex);
      const progressPercent = Math.min(
        100,
        Math.round(((maxParagraphIndex + 1) / total) * 100)
      );
      const nextProg = {
        documentId: docId,
        lastParagraphIndex,
        maxParagraphIndex,
        progressPercent,
        totalReadingSeconds: (prev?.totalReadingSeconds ?? 0) + (payload.addSeconds ?? 0),
        lastReadAt: new Date().toISOString(),
        openCount: (prev?.openCount ?? 0) + (payload.bumpOpen ? 1 : 0),
      };
      persistState({
        ...curr,
        readingProgress: {
          ...curr.readingProgress,
          [docId]: nextProg,
        },
      });
    },
    [persistState]
  );

  const saveWordHighlight = useCallback(
    (payload: {
      documentId: string;
      selectedText: string;
      lemma: string;
      phonetic?: string;
      pos?: string;
      meaning: string;
      grammarNote?: string;
      explainNote?: string;
      phrase?: string;
      phraseMeaning?: string;
      collocations?: string[];
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
    }) => {
      const curr = stateRef.current;
      if (!curr) return;
      const now = new Date().toISOString();
      const newHighlight: HighlightItem = {
        id: `hl-${Date.now()}`,
        documentId: payload.documentId,
        type: "word",
        selectedText: payload.selectedText,
        lemma: payload.lemma,
        contextSentence: payload.contextSentence,
        paragraphIndex: payload.paragraphIndex,
        startOffset: payload.startOffset,
        endOffset: payload.endOffset,
        translation: payload.meaning,
        grammarNote: payload.grammarNote,
        explainNote: payload.explainNote,
        phrase: payload.phrase,
        phraseMeaning: payload.phraseMeaning,
        createdAt: now,
      };

      const existing = curr.vocabCards.find(
        (v) => v.lemma.toLowerCase() === payload.lemma.toLowerCase()
      );
      const nextVocab: VocabCard[] = existing
        ? curr.vocabCards.map((v) =>
            v.id === existing.id
              ? {
                  ...v,
                  phonetic: v.phonetic || payload.phonetic,
                  pos: v.pos || payload.pos,
                  meaning:
                    v.meaning.includes("演示模式") || v.meaning.includes("可点击 AI")
                      ? payload.meaning
                      : v.meaning,
                  collocations: Array.from(
                    new Set([...(v.collocations || []), ...(payload.collocations || [])])
                  ),
                }
              : v
          )
        : [
            {
              id: `vocab-${Date.now()}`,
              word: payload.lemma,
              lemma: payload.lemma,
              phonetic: payload.phonetic,
              pos: payload.pos,
              meaning: payload.meaning,
              collocations: payload.collocations || [],
              bookmarked: false,
              status: "new",
              srsStage: 0,
              nextReviewAt: now,
              reviewCount: 0,
              createdAt: now,
            },
            ...curr.vocabCards,
          ];

      persistState({
        ...curr,
        highlights: [newHighlight, ...curr.highlights],
        vocabCards: nextVocab,
      });
    },
    [persistState]
  );

  const saveSentenceHighlight = useCallback(
    (payload: {
      documentId: string;
      selectedText: string;
      contextSentence: string;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
      translation?: string;
      grammarNote?: string;
    }) => {
      const curr = stateRef.current;
      if (!curr) return;
      const newHighlight: HighlightItem = {
        id: `hl-${Date.now()}`,
        documentId: payload.documentId,
        type: "sentence",
        selectedText: payload.selectedText,
        contextSentence: payload.contextSentence,
        paragraphIndex: payload.paragraphIndex,
        startOffset: payload.startOffset,
        endOffset: payload.endOffset,
        translation: payload.translation,
        grammarNote: payload.grammarNote,
        createdAt: new Date().toISOString(),
      };
      persistState({
        ...curr,
        highlights: [newHighlight, ...curr.highlights],
      });
    },
    [persistState]
  );

  const activeDoc = useMemo(() => {
    if (!state) return null;
    return state.documents.find((d) => d.id === activeDocId) || state.documents[0] || null;
  }, [state, activeDocId]);

  const handleJumpToSource = useCallback(
    (docId: string, paragraphIndex: number, highlightId: string, selectedText: string) => {
      setActiveDocId(docId);
      setActiveTab("read");
      setJumpTarget({
        documentId: docId,
        paragraphIndex,
        highlightId,
        selectedText,
        nonce: Date.now(),
      });
    },
    []
  );

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-sm text-stone-500">
        <Loader2 className="w-4 h-4 animate-spin" /> 正在加载 LexiTrace（词迹）知识库...
      </div>
    );
  }

  const dueCount = state.vocabCards.filter((v) => isDueForReview(v.nextReviewAt)).length;
  const sentenceCount = state.highlights.filter((h) => h.type === "sentence").length;

  return (
    <div className="flex min-h-screen bg-[#f7f7f5]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        counts={{
          docs: state.documents.length,
          words: state.vocabCards.length,
          sentences: sentenceCount,
          lookups: state.lookupHistory.length,
          concepts: state.concepts.length,
          dueReview: dueCount,
        }}
        hasApiKey={
          Boolean(state.settings.apiKey?.trim()) ||
          state.settings.chatEngine === "local-cli" ||
          state.settings.lookupEngine === "local-cli"
        }
        engineBadge={
          state.settings.chatEngine === "local-cli"
            ? `CLI · ${state.settings.cliTool || "claude"}`
            : state.settings.apiKey?.trim()
            ? "API 已连接"
            : "演示模式"
        }
        syncStatus={syncStatus}
        storageMode={storageMeta.storage}
        supabaseConfigured={storageMeta.configured}
        userEmail={storageMeta.userEmail}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenCloudSync={() => setShowCloudSync(true)}
      />

      <main className="flex-1 min-w-0 flex flex-col relative">
        {storageMeta.storage === "supabase" &&
          state.documents.length === 0 &&
          storageMeta.localSummary?.exists &&
          storageMeta.localSummary.documents > 0 &&
          !dismissMigrateBanner && (
            <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-950 shrink-0">
              <span>
                你的 Supabase 云端知识库目前为空，检测到本机有{" "}
                <strong>{storageMeta.localSummary.documents}</strong> 篇文章与{" "}
                <strong>{storageMeta.localSummary.vocabCards}</strong> 张词卡，是否一键导入？
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  disabled={migratingBanner}
                  onClick={async () => {
                    setMigratingBanner(true);
                    try {
                      const res = await fetch("/api/supabase/migrate-local", { method: "POST" });
                      const data = await res.json();
                      if (res.ok && data.state) {
                        setState(data.state);
                        if (data.state.documents?.[0]?.id) {
                          setActiveDocId(data.state.documents[0].id);
                        }
                      }
                    } finally {
                      setMigratingBanner(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-stone-900 text-white font-medium hover:bg-stone-800 disabled:opacity-50"
                >
                  {migratingBanner ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <UploadCloud className="w-3 h-3" />
                  )}
                  一键导入到云端
                </button>
                <button
                  onClick={() => setDismissMigrateBanner(true)}
                  className="px-2 py-1 rounded-lg text-amber-800 hover:bg-amber-100"
                >
                  稍后
                </button>
              </div>
            </div>
          )}

        <div className="flex-1 min-w-0 flex relative">
        {sidebarCollapsed && activeTab !== "read" && (
          <button
            onClick={() => setSidebarCollapsed(false)}
            className="fixed top-4 left-4 z-30 p-2 rounded-xl bg-white border border-stone-200 shadow-sm text-stone-600 hover:text-stone-950"
            title="展开左侧导航栏 (⌘\)"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
        {activeTab === "read" && (
          <ReaderView
            documents={state.documents}
            activeDoc={activeDoc}
            highlights={state.highlights}
            vocabCards={state.vocabCards}
            lookupHistory={state.lookupHistory}
            readingProgress={activeDoc ? state.readingProgress[activeDoc.id] : undefined}
            customSkills={state.customSkills || []}
            chatMessages={activeDoc ? state.chatsByDoc[activeDoc.id] || [] : []}
            settings={state.settings}
            jumpTarget={jumpTarget}
            onSelectDoc={(id) => setActiveDocId(id)}
            onToggleBookmark={(docId) => {
              persistState({
                ...state,
                documents: state.documents.map((d) =>
                  d.id === docId ? { ...d, bookmarked: !d.bookmarked } : d
                ),
              });
            }}
            onUpdateDocStatus={(docId, status) => {
              persistState({
                ...state,
                documents: state.documents.map((d) => (d.id === docId ? { ...d, status } : d)),
              });
            }}
            onUpdateStudyGuide={(docId, guide) => {
              persistState({
                ...state,
                documents: state.documents.map((d) =>
                  d.id === docId ? { ...d, studyGuide: guide, updatedAt: new Date().toISOString() } : d
                ),
              });
            }}
            onRecordLookup={(item: LookupHistoryItem) => {
              const curr = stateRef.current;
              if (!curr) return;
              const normSent = item.contextSentence.trim().toLowerCase().replace(/\s+/g, " ");
              const normText = item.selectedText.trim().toLowerCase();
              const existingIdx = curr.lookupHistory.findIndex(
                (h) =>
                  h.mode === item.mode &&
                  h.documentId === item.documentId &&
                  h.paragraphIndex === item.paragraphIndex &&
                  ((h.startOffset === item.startOffset && h.endOffset === item.endOffset) ||
                    (h.selectedText.trim().toLowerCase() === normText &&
                      h.contextSentence.trim().toLowerCase().replace(/\s+/g, " ") === normSent))
              );
              let nextHistory: LookupHistoryItem[];
              if (existingIdx >= 0) {
                const prev = curr.lookupHistory[existingIdx];
                const merged: LookupHistoryItem = {
                  ...prev,
                  ...item,
                  id: prev.id,
                  // Never downgrade an existing AI lookup back to dict-only
                  source:
                    prev.source === "ai" || (!prev.source && prev.translation)
                      ? item.source === "dict"
                        ? "ai"
                        : item.source || "ai"
                      : item.source,
                  translation:
                    item.source === "dict" && prev.source !== "dict" && prev.translation
                      ? prev.translation
                      : item.translation || prev.translation,
                  grammarNote:
                    item.source === "dict" && prev.source !== "dict"
                      ? prev.grammarNote
                      : item.grammarNote ?? prev.grammarNote,
                  phrase: item.phrase !== undefined ? item.phrase : prev.phrase,
                  phraseMeaning:
                    item.phraseMeaning !== undefined ? item.phraseMeaning : prev.phraseMeaning,
                  synonyms: item.synonyms?.length ? item.synonyms : prev.synonyms,
                  collocations: item.collocations?.length ? item.collocations : prev.collocations,
                  explainText: item.explainText || prev.explainText,
                };
                nextHistory = [
                  merged,
                  ...curr.lookupHistory.slice(0, existingIdx),
                  ...curr.lookupHistory.slice(existingIdx + 1),
                ].slice(0, 500);
              } else {
                nextHistory = [item, ...curr.lookupHistory].slice(0, 500);
              }
              persistState({
                ...curr,
                lookupHistory: nextHistory,
              });
            }}
            onUpdateReadingProgress={updateReadingProgress}
            onAddCustomSkill={(skill) => {
              const curr = stateRef.current;
              if (!curr) return;
              persistState({
                ...curr,
                customSkills: [skill, ...(curr.customSkills || [])],
              });
            }}
            onDeleteCustomSkill={(id) => {
              const curr = stateRef.current;
              if (!curr) return;
              persistState({
                ...curr,
                customSkills: (curr.customSkills || []).filter((s) => s.id !== id),
              });
            }}
            onSaveSingleMessageAsNote={(docTitle, message) => {
              const curr = stateRef.current;
              if (!curr) return;
              const now = new Date().toISOString();
              const paragraphs = message.content
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean);
              const noteDoc: DocumentItem = {
                id: `doc-ai-msg-${Date.now()}`,
                title: `AI 伴读笔记：${docTitle.slice(0, 32)}`,
                author: message.engineUsed
                  ? `LexiTrace AI (${message.engineUsed.replace("local-cli:", "")})`
                  : "LexiTrace AI 伴读",
                kind: "ai_note",
                status: "done",
                bookmarked: false,
                tags: ["AI 伴读", "对话沉淀"],
                summary: paragraphs[0]?.replace(/[#*`]/g, "").slice(0, 140),
                paragraphs: paragraphs.length > 0 ? paragraphs : [message.content],
                createdAt: now,
                updatedAt: now,
              };
              persistState({
                ...curr,
                documents: [noteDoc, ...curr.documents],
              });
            }}
            onOpenSettings={() => setShowSettings(true)}
            onNavigateTab={setActiveTab}
            leftSidebarCollapsed={sidebarCollapsed}
            onToggleLeftSidebar={() => setSidebarCollapsed((v) => !v)}
            onUpdateHighlight={(id, patch) => {
              persistState({
                ...state,
                highlights: state.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)),
              });
            }}
            onDeleteHighlight={(id) => {
              persistState({
                ...state,
                highlights: state.highlights.filter((h) => h.id !== id),
              });
            }}
            onJumpToSource={handleJumpToSource}
            onSaveWordHighlight={saveWordHighlight}
            onSaveSentenceHighlight={saveSentenceHighlight}
            onAppendChat={(docId, messages: ChatMessage[]) => {
              persistState({
                ...state,
                chatsByDoc: {
                  ...state.chatsByDoc,
                  [docId]: messages,
                },
              });
            }}
            onApplyAISummary={(docId, payload) => {
              const now = new Date().toISOString();
              const newNoteDoc: DocumentItem = {
                id: `doc-summary-${Date.now()}`,
                title: payload.noteTitle,
                author: "AI 伴读一键提炼",
                kind: "ai_note",
                status: "done",
                bookmarked: false,
                tags: ["AI 总结", "伴读沉淀"],
                summary: payload.summary,
                paragraphs: payload.noteParagraphs,
                createdAt: now,
                updatedAt: now,
              };

              const existingCornell = state.cornellNotes.find((n) => n.documentId === docId);
              const nextCornell: CornellNote[] = existingCornell
                ? state.cornellNotes.map((n) =>
                    n.documentId === docId
                      ? {
                          ...n,
                          summary: payload.summary || n.summary,
                          cues: payload.cues && payload.cues.length > 0 ? payload.cues : n.cues,
                          updatedAt: now,
                        }
                      : n
                  )
                : [
                    ...state.cornellNotes,
                    {
                      id: `cn-${Date.now()}`,
                      documentId: docId,
                      cues: payload.cues || [],
                      summary: payload.summary,
                      retelling: "",
                      updatedAt: now,
                    },
                  ];

              const nextConcepts: ConceptCard[] = payload.concept?.title
                ? [
                    {
                      id: `concept-${Date.now()}`,
                      documentId: docId,
                      title: payload.concept.title,
                      englishTerm: payload.concept.englishTerm,
                      summary: payload.concept.summary,
                      example: payload.concept.example,
                      relatedWords: [],
                      createdAt: now,
                    },
                    ...state.concepts,
                  ]
                : state.concepts;

              persistState({
                ...state,
                documents: [newNoteDoc, ...state.documents],
                cornellNotes: nextCornell,
                concepts: nextConcepts,
              });
            }}
            onOpenWordInVocab={(lemma) => {
              setSelectedLemma(lemma);
              setActiveTab("words");
            }}
          />
        )}

        {activeTab === "library" && (
          <LibraryView
            documents={state.documents}
            highlights={state.highlights}
            lookupHistory={state.lookupHistory}
            readingProgress={state.readingProgress}
            onOpenDoc={(id) => {
              setActiveDocId(id);
              setActiveTab("read");
            }}
            onAddDoc={(doc) => {
              persistState({
                ...state,
                documents: [doc, ...state.documents],
              });
            }}
            onDeleteDoc={(id) => {
              const remaining = state.documents.filter((d) => d.id !== id);
              if (activeDocId === id) setActiveDocId(remaining[0]?.id || "");
              persistState({
                ...state,
                documents: remaining,
                highlights: state.highlights.filter((h) => h.documentId !== id),
              });
            }}
            onToggleBookmark={(docId) => {
              persistState({
                ...state,
                documents: state.documents.map((d) =>
                  d.id === docId ? { ...d, bookmarked: !d.bookmarked } : d
                ),
              });
            }}
            onReplaceState={(next) => {
              setState(next);
              if (next.documents.length > 0 && !next.documents.some((d) => d.id === activeDocId)) {
                setActiveDocId(next.documents[0].id);
              }
            }}
          />
        )}

        {activeTab === "words" && (
          <VocabView
            vocabCards={state.vocabCards}
            highlights={state.highlights}
            documents={state.documents}
            settings={state.settings}
            selectedLemma={selectedLemma}
            onSelectLemma={setSelectedLemma}
            onJumpToSource={handleJumpToSource}
            onUpdateVocab={(id, patch) => {
              persistState({
                ...state,
                vocabCards: state.vocabCards.map((v) => (v.id === id ? { ...v, ...patch } : v)),
              });
            }}
            onUpdateHighlight={(id, patch) => {
              persistState({
                ...state,
                highlights: state.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)),
              });
            }}
            onDeleteVocab={(id) => {
              persistState({
                ...state,
                vocabCards: state.vocabCards.filter((v) => v.id !== id),
              });
            }}
            onGoToReview={() => setActiveTab("review")}
          />
        )}

        {activeTab === "sentences" && (
          <SentencesView
            highlights={state.highlights}
            documents={state.documents}
            onJumpToSource={handleJumpToSource}
            onDeleteHighlight={(id) => {
              persistState({
                ...state,
                highlights: state.highlights.filter((h) => h.id !== id),
              });
            }}
          />
        )}

        {activeTab === "history" && (
          <StudyHistoryView
            documents={state.documents}
            lookupHistory={state.lookupHistory}
            readingProgress={state.readingProgress}
            vocabCards={state.vocabCards}
            highlights={state.highlights}
            onPromoteWord={(item) =>
              saveWordHighlight({
                documentId: item.documentId,
                selectedText: item.selectedText,
                lemma:
                  item.lemma ||
                  item.selectedText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "") ||
                  item.selectedText.toLowerCase(),
                phonetic: item.phonetic,
                pos: item.pos,
                meaning: item.translation,
                grammarNote: item.grammarNote,
                collocations: item.collocations,
                contextSentence: item.contextSentence,
                paragraphIndex: item.paragraphIndex,
                startOffset: item.startOffset,
                endOffset: item.endOffset,
              })
            }
            onPromoteSentence={(item) =>
              saveSentenceHighlight({
                documentId: item.documentId,
                selectedText: item.selectedText,
                contextSentence: item.contextSentence,
                paragraphIndex: item.paragraphIndex,
                startOffset: item.startOffset,
                endOffset: item.endOffset,
                translation: item.translation,
                grammarNote: item.grammarNote,
              })
            }
            onDeleteLookup={(id) => {
              persistState({
                ...state,
                lookupHistory: state.lookupHistory.filter((l) => l.id !== id),
              });
            }}
            onJumpToSource={handleJumpToSource}
          />
        )}

        {activeTab === "concepts" && (
          <ConceptsView
            concepts={state.concepts}
            documents={state.documents}
            onOpenWord={(lemma) => {
              setSelectedLemma(lemma);
              setActiveTab("words");
            }}
            onAddConcept={(c) => {
              persistState({
                ...state,
                concepts: [c, ...state.concepts],
              });
            }}
          />
        )}

        {activeTab === "notes" && (
          <CornellNotesView
            documents={state.documents}
            cornellNotes={state.cornellNotes}
            settings={state.settings}
            onSaveCornell={(updated) => {
              const exists = state.cornellNotes.some((n) => n.documentId === updated.documentId);
              persistState({
                ...state,
                cornellNotes: exists
                  ? state.cornellNotes.map((n) =>
                      n.documentId === updated.documentId ? updated : n
                    )
                  : [...state.cornellNotes, updated],
              });
            }}
          />
        )}

        {activeTab === "review" && (
          <ReviewView
            vocabCards={state.vocabCards}
            highlights={state.highlights}
            documents={state.documents}
            onUpdateVocab={(id, patch) => {
              persistState({
                ...state,
                vocabCards: state.vocabCards.map((v) => (v.id === id ? { ...v, ...patch } : v)),
              });
            }}
            onJumpToSource={handleJumpToSource}
          />
        )}
        </div>
      </main>

      {showSettings && (
        <SettingsModal
          settings={state.settings}
          fullState={state}
          onSaveSettings={(nextSettings: AISettings) => {
            persistState({ ...state, settings: nextSettings });
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showCloudSync && (
        <CloudSyncModal
          configured={storageMeta.configured}
          storage={storageMeta.storage}
          userEmail={storageMeta.userEmail}
          localSummary={storageMeta.localSummary}
          onAuthChanged={async () => {
            setDismissMigrateBanner(false);
            await loadState();
          }}
          onMigratedState={(next) => {
            setState(next);
            if (next.documents.length > 0 && !activeDocId) {
              setActiveDocId(next.documents[0].id);
            }
          }}
          onClose={() => setShowCloudSync(false)}
        />
      )}
    </div>
  );
}
