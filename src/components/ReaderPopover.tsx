"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUpRight,
  AudioLines,
  BookA,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  PencilLine,
  Quote,
  RefreshCw,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { LocalDictResult } from "@/lib/local-dictionary";
import type { OxfordEntry } from "@/lib/hkoup";
import { oxfordAudioAccent, oxfordMediaUrl } from "@/lib/oxford-ui";
import { describeReviewSchedule } from "@/lib/srs";
import { isViewingPhraseInPopup, resolvePopupSaveTarget } from "@/lib/vocab-kind";
import {
  MARK_COLORS,
  MARK_STYLE_OPTIONS,
  markStyleLabel,
} from "@/lib/highlight-marks";
import type { HighlightItem, HighlightMark, HighlightMarkStyle, VocabCard } from "@/lib/types";
import { OxfordEntryPanel } from "./OxfordEntryPanel";

/** Compact line-style glyphs drawn inline (independent of icon library versions). */
export function MarkStyleGlyph({
  style,
  className = "w-3.5 h-3.5",
}: {
  style: HighlightMarkStyle;
  className?: string;
}) {
  if (style === "highlight") {
    return (
      <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
        <rect x="1.5" y="9.5" width="13" height="4.5" rx="1.5" fill="currentColor" opacity="0.5" />
        <path
          d="M5.2 9.5L8 2.8h3.2L9.8 9.5H5.2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (style === "underline") {
    return (
      <svg
        viewBox="0 0 16 16"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        aria-hidden="true"
      >
        <path d="M5 2.4v4.8a3 3 0 0 0 6 0V2.4" />
        <path d="M3 13.2h10" strokeLinecap="round" />
      </svg>
    );
  }
  if (style === "wavy") {
    return (
      <svg
        viewBox="0 0 16 16"
        className={className}
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path d="M3.5 4.2h9" strokeWidth="1.2" opacity="0.28" strokeLinecap="round" />
        <path
          d="M1.4 10.2c1.2-2.1 2.1-2.1 3.3 0s2.1 2.1 3.3 0 2.1-2.1 3.3 0 1.8 1.6 3.3.1"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d="M5.5 2.8h5M6.8 2.8v10.4M9.2 2.8v10.4" strokeWidth="1.1" opacity="0.3" />
      <path d="M1.8 8h12.4" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export interface OtherContextMatch {
  id: string;
  documentId: string;
  docTitle: string;
  isSameDoc: boolean;
  paragraphIndex: number;
  startOffset: number;
  selectedText: string;
  translation: string;
  contextSentence: string;
  source: "vocab" | "ai" | "dict";
  highlightId?: string;
  createdAt: string;
}

export interface SelectionPopupState {
  selectedText: string;
  contextSentence: string;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  mode: "word" | "sentence";
  activeCardTab: "word" | "phrase";
  sourceTab: "ai" | "dict" | "explain";
  cacheTier: "same-sentence" | "other-contexts" | "new";
  top: number;
  left: number;
  anchorRect: { top: number; bottom: number; left: number; width: number };
  loading: boolean;
  dictLoading?: boolean;
  dictResult?: LocalDictResult | null;
  explainLoading?: boolean;
  explainText?: string;
  result?: {
    lemma?: string;
    phonetic?: string;
    pos?: string;
    translation?: string;
    grammarNote?: string;
    phrase?: string | null;
    phraseMeaning?: string | null;
    synonyms?: string[];
    collocations?: string[];
    usedMock?: boolean;
  };
  otherContexts: OtherContextMatch[];
  showOtherContexts: boolean;
  error?: string;
  savedTag?: string;
  loggedToHistory?: boolean;
  priorLookupCount?: number;
  /** Bound highlight when the selected span itself is a highlight (word or sentence). */
  activeHighlightId?: string;
  /** Enclosing colored/saved sentence when user tapped a single word inside that sentence. */
  coveringHighlightId?: string;
  openNoteOnStart?: boolean;
  openMarksOnStart?: boolean;
}

export interface ReaderPopoverTheme {
  border: string;
  title: string;
  body: string;
  muted: string;
  subtleCard: string;
}

export interface ReaderPopoverProps {
  variant?: "floating" | "docked";
  popup: SelectionPopupState;
  popupRef: React.RefObject<HTMLDivElement | null>;
  isDark: boolean;
  ts: ReaderPopoverTheme;
  aiReady: boolean;
  brushStyle: HighlightMarkStyle;
  brushColor: string;
  activeHighlight?: HighlightItem;
  activeHighlightMark?: HighlightMark;
  coveringHighlight?: HighlightItem;
  coveringHighlightMark?: HighlightMark;
  activeOxford: OxfordEntry | null;
  onActiveOxfordChange: (entry: OxfordEntry | null) => void;
  popupAlreadyInVocab: boolean;
  existingVocabCard?: VocabCard;
  priorLookupCount?: number;
  onUpdateVocabMeaning?: (meaning: string) => void;
  onOpenWordInVocab?: (lemma: string) => void;
  stopOxfordAudioRef: React.MutableRefObject<() => void>;
  onBeforePlayOxfordAudio: () => void;
  onDraggedChange: (dragged: boolean) => void;
  onClose: () => void;
  onUpdatePopup: React.Dispatch<React.SetStateAction<SelectionPopupState | null>>;
  onRunAILookup: (p: SelectionPopupState) => void;
  onRunAIExplain: (p: SelectionPopupState) => void;
  onSpeakOnce: (text: string) => void;
  onReadFromHere: (paragraphIndex: number, startOffset: number) => void;
  onEditSource: (p: SelectionPopupState) => void;
  onApplyMark: (style: HighlightMarkStyle, color: string) => void;
  onRememberBrush: (style: HighlightMarkStyle, color: string) => void;
  onSaveNote: (note: string) => void;
  onDeleteHighlight: (hl: HighlightItem) => void;
  onSwitchToCoveringSentence: (hl: HighlightItem) => void;
  onSaveAsWord: () => void;
  onSaveAsSentence: () => void;
  onAskAI: (selectedText: string) => void;
  onOpenSettings: () => void;
  onOpenImage: (url: string, alt: string) => void;
  onJumpToSource: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
}

const POPOVER_MAX_WIDTH = 432;
const VIEWPORT_MARGIN = 12;
const TOP_SAFE = 58;
const BOTTOM_SAFE = 62;

export function ReaderPopover({
  variant = "floating",
  popup,
  popupRef,
  isDark,
  ts,
  aiReady,
  brushStyle,
  brushColor,
  activeHighlight,
  activeHighlightMark,
  coveringHighlight,
  coveringHighlightMark,
  activeOxford,
  onActiveOxfordChange,
  popupAlreadyInVocab,
  existingVocabCard,
  priorLookupCount = 0,
  onUpdateVocabMeaning,
  onOpenWordInVocab,
  stopOxfordAudioRef,
  onBeforePlayOxfordAudio,
  onDraggedChange,
  onClose,
  onUpdatePopup,
  onRunAILookup,
  onRunAIExplain,
  onSpeakOnce,
  onReadFromHere,
  onEditSource,
  onApplyMark,
  onRememberBrush,
  onSaveNote,
  onDeleteHighlight,
  onSwitchToCoveringSentence,
  onSaveAsWord,
  onSaveAsSentence,
  onAskAI,
  onOpenSettings,
  onOpenImage,
  onJumpToSource,
}: ReaderPopoverProps) {
  const [showMarkBar, setShowMarkBar] = useState(
    Boolean(popup.openMarksOnStart || activeHighlight)
  );
  const [showNoteEditor, setShowNoteEditor] = useState(Boolean(popup.openNoteOnStart));
  const [noteDraft, setNoteDraft] = useState(activeHighlight?.userNote || "");
  const [noteDirty, setNoteDirty] = useState(false);
  const [showDictDetails, setShowDictDetails] = useState(false);
  const [copiedHeadword, setCopiedHeadword] = useState(false);
  const [activeMdxIdx, setActiveMdxIdx] = useState(0);
  const [showMdxPanel, setShowMdxPanel] = useState(true);

  // Coordinated Oxford HTML5 audio player shared across headword + example clips
  const [playingKey, setPlayingKey] = useState("");
  const [audioError, setAudioError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Dynamic positioning with ResizeObserver + unified 12px drag bounds
  const [clampedPos, setClampedPos] = useState<{ top: number; left: number } | null>(null);
  const [dragPos, setDragPos] = useState<{ top: number; left: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  // Exclude activeHighlightId so coloring/uncoloring the same word never resets drag, audio, or note draft
  const popupIdentity = `${popup.paragraphIndex}:${popup.startOffset}:${popup.endOffset}:${popup.mode}`;

  // Sync ref for flushing dirty note drafts on Esc / outside-click / scroll / word-switch unmount
  const noteFlushRef = useRef({
    noteDirty: false,
    noteDraft: "",
    prevNote: "",
    hasActiveHl: false,
    onSaveNote,
  });
  noteFlushRef.current = {
    noteDirty,
    noteDraft,
    prevNote: (activeHighlight?.userNote || "").trim(),
    hasActiveHl: Boolean(activeHighlight),
    onSaveNote,
  };

  function flushPendingNoteFromRef() {
    const snap = noteFlushRef.current;
    if (!snap.noteDirty) return;
    snap.noteDirty = false;
    const trimmed = snap.noteDraft.trim();
    if (trimmed !== snap.prevNote && (trimmed.length > 0 || snap.hasActiveHl)) {
      snap.onSaveNote(trimmed);
    }
  }

  function stopOxfordAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingKey("");
  }

  useEffect(() => {
    stopOxfordAudioRef.current = stopOxfordAudio;
    return () => {
      stopOxfordAudio();
      stopOxfordAudioRef.current = () => {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset per-selection local UI when selection identity changes, flushing any unsaved note first
  useEffect(() => {
    stopOxfordAudio();
    setAudioError("");
    setDragPos(null);
    onDraggedChange(false);
    setShowDictDetails(false);
    setActiveMdxIdx(0);
    setShowMdxPanel(true);
    setShowMarkBar(Boolean(popup.openMarksOnStart || activeHighlight));
    setShowNoteEditor(Boolean(popup.openNoteOnStart));
    setNoteDraft(activeHighlight?.userNote || "");
    setNoteDirty(false);
    return () => {
      flushPendingNoteFromRef();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popupIdentity]);

  // Keep noteDraft synced if highlight updates externally while not dirty
  useEffect(() => {
    if (!noteDirty) {
      setNoteDraft(activeHighlight?.userNote || "");
    }
  }, [activeHighlight?.userNote, noteDirty]);

  // Auto-open mark bar once a highlight binds after clicking a color
  useEffect(() => {
    if (activeHighlight) {
      setShowMarkBar(true);
    }
  }, [activeHighlight?.id]);

  // Clamp position dynamically via ResizeObserver whenever content grows/shrinks (floating mode only)
  useLayoutEffect(() => {
    if (variant === "docked" || dragPos) return;
    const el = popupRef.current;
    if (!el) return;

    const recompute = () => {
      const rect = el.getBoundingClientRect();
      const h = rect.height || 360;
      const w = rect.width || Math.min(POPOVER_MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const anchor = popup.anchorRect;

      const spaceBelow = vh - BOTTOM_SAFE - (anchor.bottom + 10);
      const spaceAbove = anchor.top - 10 - TOP_SAFE;
      let top: number;
      if (h <= spaceBelow) {
        top = anchor.bottom + 10;
      } else if (h <= spaceAbove) {
        top = anchor.top - h - 10;
      } else if (spaceBelow >= spaceAbove) {
        top = Math.max(TOP_SAFE, vh - BOTTOM_SAFE - h);
      } else {
        top = TOP_SAFE;
      }
      top = Math.max(TOP_SAFE, Math.min(top, Math.max(TOP_SAFE, vh - BOTTOM_SAFE - h)));

      const desiredLeft = anchor.left + anchor.width / 2 - w / 2;
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(desiredLeft, Math.max(VIEWPORT_MARGIN, vw - w - VIEWPORT_MARGIN))
      );

      setClampedPos((prev) =>
        prev && Math.abs(prev.top - top) < 1 && Math.abs(prev.left - left) < 1
          ? prev
          : { top, left }
      );
    };

    recompute();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(recompute) : null;
    ro?.observe(el);
    window.addEventListener("resize", recompute);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", recompute);
    };
  }, [variant, popup.anchorRect, dragPos, popupRef, popupIdentity]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  function playOxfordAudio(key: string) {
    const wasSame = playingKey === key;
    stopOxfordAudio();
    if (wasSame) return;
    setAudioError("");
    onBeforePlayOxfordAudio();
    const audio = new Audio(oxfordMediaUrl(key));
    audioRef.current = audio;
    setPlayingKey(key);
    audio.onended = () => {
      if (audioRef.current === audio) stopOxfordAudio();
    };
    audio.play().catch(() => {
      if (audioRef.current !== audio) return;
      stopOxfordAudio();
      setAudioError("录音暂时无法播放，请重试。");
    });
  }

  function flushNoteIfDirty() {
    flushPendingNoteFromRef();
    setNoteDirty(false);
  }

  function handleCloseWithFlush() {
    flushNoteIfDirty();
    stopOxfordAudio();
    onClose();
  }

  function handleHeaderMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (variant === "docked") return;
    if ((e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    const el = popupRef.current;
    if (!el) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initLeft = rect.left;
    const initTop = rect.top;
    const w = rect.width;
    const h = rect.height;

    const onMove = (ev: MouseEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(vw - w - VIEWPORT_MARGIN, initLeft + (ev.clientX - startX))
      );
      const nextTop = Math.max(
        VIEWPORT_MARGIN,
        Math.min(vh - h - VIEWPORT_MARGIN, initTop + (ev.clientY - startY))
      );
      setDragPos({ top: nextTop, left: nextLeft });
      onDraggedChange(true);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current?.();
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    dragCleanupRef.current = onUp;
  }

  const effectiveStyle: HighlightMarkStyle = activeHighlightMark?.style || brushStyle;
  const effectiveColor = activeHighlightMark?.color || brushColor;
  const hasNote = Boolean(activeHighlight?.userNote?.trim());
  const showCoveringBanner =
    popup.mode === "word" &&
    Boolean(coveringHighlight) &&
    coveringHighlight?.id !== activeHighlight?.id;

  const oxfordInitial = popup.dictResult?.oxford || null;
  const currentOxford = activeOxford || oxfordInitial;
  const showingPhrase = isViewingPhraseInPopup(popup);
  const saveTarget = resolvePopupSaveTarget(
    popup,
    currentOxford?.word || popup.dictResult?.matchedWord
  );
  const isPhraseTarget = popup.mode === "word" && saveTarget.kind === "phrase";
  const headwordOxfordAudio =
    popup.mode === "word" && !isPhraseTarget && currentOxford && currentOxford.audio.length > 0
      ? currentOxford.audio
      : [];

  const displayBrPhonetic = isPhraseTarget
    ? undefined
    : currentOxford?.brPhonetic || popup.dictResult?.brPhonetic;
  const displayAmPhonetic = isPhraseTarget
    ? undefined
    : currentOxford?.amPhonetic || popup.dictResult?.amPhonetic;
  const displayPos = isPhraseTarget
    ? "词组"
    : popup.sourceTab === "dict"
    ? currentOxford?.posSummary || popup.dictResult?.posSummary
    : popup.result?.pos || currentOxford?.posSummary || popup.dictResult?.posSummary;

  const displayHeadword = showingPhrase
    ? popup.result!.phrase!.trim()
    : popup.sourceTab === "dict" && (currentOxford?.word || popup.dictResult?.matchedWord)
    ? currentOxford?.word || popup.dictResult?.matchedWord
    : popup.selectedText;

  const posTop = dragPos ? dragPos.top : clampedPos ? clampedPos.top : popup.top;
  const posLeft = dragPos
    ? dragPos.left
    : clampedPos
    ? clampedPos.left
    : Math.max(
        VIEWPORT_MARGIN,
        Math.min(
          popup.left,
          Math.max(
            VIEWPORT_MARGIN,
            (typeof window !== "undefined" ? window.innerWidth : 440) -
              POPOVER_MAX_WIDTH -
              VIEWPORT_MARGIN
          )
        )
      );

  const configPrompt = (title: string, desc: string) => (
    <div className="py-2 space-y-2.5">
      <div className={`text-[13px] font-medium ${ts.title}`}>{title}</div>
      <p className={`text-[12px] leading-relaxed ${ts.muted}`}>{desc}</p>
      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => {
            handleCloseWithFlush();
            onOpenSettings();
          }}
          className="apple-btn-primary !py-1.5 !px-3.5 !text-[12px]"
        >
          去设置
        </button>
        {popup.mode === "word" && (
          <button
            type="button"
            onClick={() =>
              onUpdatePopup((p) => (p ? { ...p, sourceTab: "dict", error: undefined } : null))
            }
            className="apple-btn !py-1.5 !px-3 !text-[12px]"
          >
            返回词典
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={popupRef}
      data-reader-popover="true"
      data-dark={isDark ? "true" : undefined}
      style={
        variant === "docked"
          ? undefined
          : {
              top: posTop,
              left: posLeft,
              width: `min(${POPOVER_MAX_WIDTH}px, calc(100vw - 24px))`,
            }
      }
      role={variant === "docked" ? "region" : "dialog"}
      aria-label="查词与释义"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={
        variant === "docked"
          ? `flex-1 min-h-0 flex flex-col text-[13px] overflow-hidden ${
              isDark ? "bg-[#242427] text-zinc-100" : "bg-white text-[#1d1d1f]"
            }`
          : `fixed z-40 max-h-[min(560px,calc(100vh-116px))] flex flex-col rounded-2xl text-[13px] overflow-hidden ${
              isDark
                ? "bg-[#242427] text-zinc-100 border border-white/10 shadow-2xl"
                : "apple-popover"
            }`
      }
    >
      {/* Row 1: Compact 1-line bar (Tabs + compact tools) */}
      <div
        onMouseDown={handleHeaderMouseDown}
        className={`shrink-0 px-3 py-2 border-b ${ts.border} flex items-center justify-between gap-2 select-none ${
          variant === "docked" ? "" : "cursor-grab active:cursor-grabbing"
        }`}
      >
        <div className="apple-segmented" role="tablist" aria-label="查词视图切换">
          {popup.mode === "word" && (
            <button
              type="button"
              role="tab"
              aria-selected={popup.sourceTab === "dict"}
              data-active={popup.sourceTab === "dict"}
              onClick={() =>
                onUpdatePopup((p) => (p ? { ...p, sourceTab: "dict", error: undefined } : null))
              }
            >
              词典
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={popup.sourceTab === "ai"}
            data-active={popup.sourceTab === "ai"}
            onClick={() => {
              if (popup.mode === "word" && !popup.result && !popup.loading && aiReady) {
                onRunAILookup(popup);
              } else {
                onUpdatePopup((p) => (p ? { ...p, sourceTab: "ai", error: undefined } : null));
              }
            }}
          >
            语境
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={popup.sourceTab === "explain"}
            data-active={popup.sourceTab === "explain"}
            onClick={() => {
              if (popup.explainText) {
                onUpdatePopup((p) => (p ? { ...p, sourceTab: "explain" } : null));
              } else if (aiReady) {
                onRunAIExplain(popup);
              } else {
                onUpdatePopup((p) => (p ? { ...p, sourceTab: "explain" } : null));
              }
            }}
          >
            讲解
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {/* Brush / highlight toggle */}
          <button
            type="button"
            onClick={() => setShowMarkBar((v) => !v)}
            title={showMarkBar ? "收起标色工具" : "标色/划线"}
            aria-label="标色工具"
            aria-pressed={showMarkBar}
            className={`relative w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              showMarkBar || activeHighlightMark
                ? "bg-[#0071E3]/12 text-[#0071E3]"
                : `${ts.muted} hover:bg-current/5`
            }`}
          >
            <MarkStyleGlyph style={effectiveStyle} className="w-3.5 h-3.5" />
            {activeHighlightMark && (
              <span
                className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ${
                  isDark ? "ring-zinc-900" : "ring-white"
                }`}
                style={{ backgroundColor: activeHighlightMark.color }}
              />
            )}
          </button>

          {/* Unified Note (批注) toggle */}
          <button
            type="button"
            onClick={() => setShowNoteEditor((v) => !v)}
            title={hasNote ? "查看/编辑批注" : "添加批注"}
            aria-label="批注"
            aria-pressed={showNoteEditor}
            className={`relative w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              showNoteEditor || hasNote
                ? "bg-[#0071E3]/12 text-[#0071E3]"
                : `${ts.muted} hover:bg-current/5`
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            {hasNote && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#0071E3]" />
            )}
          </button>

          {/* Edit source text */}
          <button
            type="button"
            onClick={() => {
              flushNoteIfDirty();
              onEditSource(popup);
            }}
            title="编辑原文"
            aria-label="编辑原文"
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${ts.muted} hover:bg-current/5`}
          >
            <PencilLine className="w-3.5 h-3.5" />
          </button>

          {/* Read aloud from here */}
          <button
            type="button"
            onClick={() => {
              flushNoteIfDirty();
              stopOxfordAudio();
              onReadFromHere(popup.paragraphIndex, popup.startOffset);
            }}
            title="从这里朗读"
            aria-label="从这里朗读"
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${ts.muted} hover:bg-current/5`}
          >
            <AudioLines className="w-3.5 h-3.5" />
          </button>

          {/* Close (floating mode only; docked mode uses the right sidebar toggle) */}
          {variant !== "docked" && (
            <button
              type="button"
              onClick={handleCloseWithFlush}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${ts.muted} hover:bg-current/5`}
              title="关闭 (Esc)"
              aria-label="关闭浮窗"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Covering sentence shortcut bar when user tapped a word inside a marked sentence */}
      {showCoveringBanner && coveringHighlight && (
        <div
          className={`shrink-0 px-3 py-1.5 border-b ${ts.border} flex items-center justify-between gap-2 text-[11.5px] ${
            isDark ? "bg-white/[0.03]" : "bg-[#f8f8fa]"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: coveringHighlightMark?.color || "#0a84ff" }}
            />
            <span className={`truncate ${ts.muted}`}>
              所在已标色句：{coveringHighlight.selectedText}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              flushNoteIfDirty();
              onSwitchToCoveringSentence(coveringHighlight);
            }}
            className="shrink-0 text-[#0071E3] font-medium hover:underline"
          >
            编辑此句标注 →
          </button>
        </div>
      )}

      {/* Contextual single-row Mark Strip (color + style + delete) */}
      {showMarkBar && (
        <div
          className={`shrink-0 px-3 py-1.5 border-b ${ts.border} flex items-center justify-between gap-2 select-none ${
            isDark ? "bg-white/[0.02]" : "bg-[#fafafa]"
          }`}
        >
          <div className="flex items-center gap-1.5">
            {MARK_COLORS.map((c) => {
              const selected =
                (activeHighlightMark ? activeHighlightMark.color : effectiveColor).toLowerCase() ===
                c.color.toLowerCase();
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => onApplyMark(effectiveStyle, c.color)}
                  title={`用${markStyleLabel(effectiveStyle)}标记（${c.label}）`}
                  aria-label={`标记为${c.label}${markStyleLabel(effectiveStyle)}`}
                  style={{ backgroundColor: c.color }}
                  className={`w-4 h-4 rounded-full border border-black/15 transition-transform hover:scale-110 ${
                    selected ? "ring-2 ring-[#0071E3]/60 ring-offset-1" : ""
                  }`}
                />
              );
            })}
          </div>

          <div className={`flex items-center gap-0.5 pl-1.5 border-l ${ts.border}`}>
            {MARK_STYLE_OPTIONS.map((opt) => {
              const active = effectiveStyle === opt.style;
              return (
                <button
                  key={opt.style}
                  type="button"
                  onClick={() => {
                    if (activeHighlight || active) {
                      onApplyMark(opt.style, effectiveColor);
                    } else {
                      onRememberBrush(opt.style, effectiveColor);
                    }
                  }}
                  title={
                    activeHighlight
                      ? `切换为${opt.label}`
                      : active
                      ? `用当前色${opt.label}标记`
                      : `切换笔刷为${opt.label}`
                  }
                  aria-label={`${opt.label}笔刷`}
                  aria-pressed={active}
                  className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                    active ? "bg-[#0071E3]/15 text-[#0071E3]" : `${ts.muted} hover:bg-current/5`
                  }`}
                >
                  <MarkStyleGlyph style={opt.style} className="w-3.5 h-3.5" />
                </button>
              );
            })}

            {activeHighlight && (
              <button
                type="button"
                onClick={() => {
                  noteFlushRef.current.noteDirty = false;
                  setNoteDirty(false);
                  onDeleteHighlight(activeHighlight);
                }}
                title="删除此标注"
                aria-label="删除此标注"
                className={`w-6 h-6 ml-0.5 rounded-md flex items-center justify-center transition-all active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${isDark ? "text-[#FF453A]/85 hover:text-[#FF453A] hover:bg-[#FF453A]/14" : "text-[#D70015]/85 hover:text-[#D70015] hover:bg-[#FF3B30]/10"}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unified Inline Note (批注) Editor */}
      {showNoteEditor && (
        <div
          className={`shrink-0 px-3 py-2 border-b ${ts.border} space-y-1.5 ${
            isDark ? "bg-white/[0.03]" : "bg-[#f8f9fb]"
          }`}
        >
          <textarea
            aria-label="批注内容"
            rows={2}
            value={noteDraft}
            onChange={(e) => {
              setNoteDraft(e.target.value);
              setNoteDirty(true);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                noteFlushRef.current.noteDirty = false;
                setNoteDirty(false);
                onSaveNote(noteDraft.trim());
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setShowNoteEditor(false);
              }
            }}
            placeholder="写下批注… (⌘+Enter 保存 · Esc 收起)"
            className={`w-full rounded-lg border px-2.5 py-1.5 text-[12.5px] leading-snug resize-none focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 ${
              isDark
                ? "bg-zinc-900/80 border-white/12 text-zinc-100 placeholder:text-zinc-500"
                : "bg-white border-black/12 text-[#1d1d1f] placeholder:text-[#98989f]"
            }`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] ${ts.muted}`}>
              {activeHighlight ? "保存在当前标注" : "保存时自动附带当前标色"}
            </span>
            <div className="flex items-center gap-1.5">
              {hasNote && (
                <button
                  type="button"
                  onClick={() => {
                    noteFlushRef.current.noteDirty = false;
                    setNoteDraft("");
                    setNoteDirty(false);
                    onSaveNote("");
                  }}
                  className={`text-[11.5px] hover:underline px-1.5 py-0.5 ${isDark ? "text-[#FF453A]" : "text-[#D70015]"}`}
                >
                  清空
                </button>
              )}
              <button
                type="button"
                disabled={!noteDirty && !noteDraft.trim()}
                onClick={() => {
                  noteFlushRef.current.noteDirty = false;
                  setNoteDirty(false);
                  onSaveNote(noteDraft.trim());
                }}
                className="rounded-full bg-[#0071E3] text-white px-3 py-0.5 text-[11.5px] font-medium disabled:opacity-40"
              >
                保存批注
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Fixed Headword + UK/US IPA + Real Oxford Audio (or fallback TTS) */}
      <div
        onMouseDown={handleHeaderMouseDown}
        className={`shrink-0 px-3.5 py-2.5 border-b ${ts.border} space-y-1.5 select-none`}
      >
        {popup.mode === "word" && popup.sourceTab === "ai" && popup.result?.phrase && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdatePopup((p) => (p ? { ...p, activeCardTab: "phrase" } : null))
              }
              className={`px-2 py-0.5 rounded-md text-[11.5px] font-medium transition-colors ${
                popup.activeCardTab === "phrase"
                  ? "bg-[#0071E3]/12 text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/5`
              }`}
            >
              {popup.result.phrase}
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdatePopup((p) => (p ? { ...p, activeCardTab: "word" } : null))
              }
              className={`px-2 py-0.5 rounded-md text-[11.5px] font-medium transition-colors ${
                popup.activeCardTab === "word"
                  ? "bg-[#0071E3]/12 text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/5`
              }`}
            >
              {popup.selectedText}
            </button>
          </div>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className={`font-semibold leading-snug break-words select-text ${
                  popup.mode === "word" ? "text-[20px] tracking-[-0.025em] tabular-nums" : "text-[13.5px] line-clamp-2"
                } ${ts.title}`}
              >
                {displayHeadword}
              </span>
              {popup.mode === "word" && displayPos && (
                isPhraseTarget ? (
                  <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md ${isDark ? "bg-white/10 text-zinc-300" : "bg-black/[0.05] text-[#515154]"}`}>
                    {displayPos}
                  </span>
                ) : (
                  <span className={`font-serif-reading italic text-[12.5px] ${ts.muted}`}>{displayPos}</span>
                )
              )}
              {popup.mode === "word" && priorLookupCount >= 2 && (
                <span
                  title={`历史累计查阅 ${priorLookupCount} 次`}
                  className={`text-[10.5px] font-medium tabular-nums px-1.5 py-0.5 rounded-full ${
                    isDark ? "bg-white/[0.07] text-zinc-400" : "bg-black/[0.045] text-[#6e6e73]"
                  }`}
                >
                  已查 {priorLookupCount} 次
                </span>
              )}
            </div>

            {popup.mode === "word" ? (
              !isPhraseTarget &&
              (displayBrPhonetic || displayAmPhonetic || popup.result?.phonetic) && (
                <div
                  className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[12px] tracking-[0.01em] select-text ${ts.muted}`}
                >
                  {displayBrPhonetic && (
                    <span>
                      <span className="opacity-60 mr-0.5">英</span>
                      {displayBrPhonetic}
                    </span>
                  )}
                  {displayAmPhonetic && (
                    <span>
                      <span className="opacity-60 mr-0.5">美</span>
                      {displayAmPhonetic}
                    </span>
                  )}
                  {!displayBrPhonetic && !displayAmPhonetic && popup.result?.phonetic && (
                    <span>{popup.result.phonetic}</span>
                  )}
                </div>
              )
            ) : (
              <div className={`text-[11.5px] tabular-nums ${ts.muted} mt-0.5`}>
                第 {popup.paragraphIndex + 1} 段
                {hasNote && !showNoteEditor && (
                  <button
                    type="button"
                    onClick={() => setShowNoteEditor(true)}
                    className={`ml-2 hover:underline ${
                      isDark ? "text-[#64D2FF]" : "text-[#0071E3]"
                    }`}
                  >
                    查看批注
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right side: Oxford real UK/US audio buttons OR fallback browser TTS */}
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            {headwordOxfordAudio.length > 0 ? (
              headwordOxfordAudio.map((key) => {
                const accent = oxfordAudioAccent(key);
                const active = playingKey === key;
                const Icon = active ? Square : Volume2;
                const label = `${accent ? accent + "式" : ""}真人发音`;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => playOxfordAudio(key)}
                    aria-label={label}
                    title={label}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-medium transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/30 ${
                      active
                        ? "bg-[#0071E3] text-white"
                        : isDark
                        ? "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]"
                        : "bg-black/[0.045] text-[#3a3a3e] hover:bg-current/[0.09]"
                    }`}
                  >
                    <Icon size={12} />
                    {accent || "音"}
                  </button>
                );
              })
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopOxfordAudio();
                  onSpeakOnce(
                    popup.sourceTab === "ai" &&
                      popup.activeCardTab === "phrase" &&
                      popup.result?.phrase
                      ? popup.result.phrase
                      : popup.selectedText
                  );
                }}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${ts.muted} hover:bg-current/5`}
                title="系统朗读"
                aria-label="系统朗读"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            )}

            {popup.mode === "word" && (
              <button
                type="button"
                onClick={() => {
                  stopOxfordAudio();
                  const targetWord = displayHeadword || popup.selectedText;
                  if (typeof window !== "undefined" && window.speechSynthesis) {
                    window.speechSynthesis.cancel();
                    const u = new SpeechSynthesisUtterance(targetWord);
                    u.lang = "en-US";
                    u.rate = 0.7;
                    window.speechSynthesis.speak(u);
                  } else {
                    onSpeakOnce(targetWord);
                  }
                }}
                title="0.7× 慢速跟读发音"
                aria-label="0.7倍慢速发音"
                className={`inline-flex items-center justify-center rounded-full px-1.5 py-1 text-[10.5px] font-medium tabular-nums transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/30 ${
                  isDark
                    ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
                    : "bg-black/[0.04] text-[#515154] hover:bg-current/[0.09]"
                }`}
              >
                0.7×
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const headwordText = displayHeadword || popup.selectedText;
                const gloss =
                  popup.result?.translation ||
                  popup.dictResult?.oxford?.senses?.[0]?.zh ||
                  popup.dictResult?.chineseMeanings?.[0] ||
                  "";
                const payload = gloss ? `${headwordText} — ${gloss}` : headwordText;
                navigator.clipboard?.writeText(payload).catch(() => {});
                setCopiedHeadword(true);
                setTimeout(() => setCopiedHeadword(false), 1400);
              }}
              title="复制词条与释义"
              aria-label={copiedHeadword ? "已复制词条" : "复制词条与释义"}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/30 ${
                copiedHeadword
                  ? isDark
                    ? "text-[#64D2FF]"
                    : "text-[#0071E3]"
                  : `${ts.muted} hover:bg-current/5`
              }`}
            >
              {copiedHeadword ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>

            {popup.sourceTab === "ai" && popup.result && aiReady && (
              <button
                type="button"
                onClick={() => onRunAILookup(popup)}
                disabled={popup.loading}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${ts.muted} hover:bg-current/5`}
                title="重新解析"
                aria-label="重新解析"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${popup.loading ? "animate-spin" : ""}`} />
              </button>
            )}
          </div>
        </div>

        {audioError && (
          <p role="alert" className={`text-[11.5px] ${isDark ? "text-[#FF453A]" : "text-[#D70015]"}`}>
            {audioError}
          </p>
        )}
      </div>

      {/* Scrollable Body (2.5x taller reading space!) */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto popup-scroll scroll-pt-3 px-3.5 py-3 space-y-3 ${ts.body}`}
      >
        {/* Saved note preview card when not editing */}
        {hasNote && !showNoteEditor && (
          <button
            type="button"
            onClick={() => setShowNoteEditor(true)}
            className={`w-full text-left rounded-xl px-3 py-2 border-l-2 text-[12px] leading-snug transition-colors ${
              isDark
                ? "bg-white/[0.04] border-white/25 text-zinc-200 hover:bg-white/[0.07]"
                : "bg-black/[0.028] border-black/20 text-[#1d1d1f] hover:bg-current/[0.06]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className={`text-[11px] font-medium inline-flex items-center gap-1 ${ts.muted}`}>
                <MessageSquareText className="w-3 h-3" /> 批注
              </span>
              <span className={`text-[10.5px] ${ts.muted}`}>点击编辑</span>
            </div>
            <p className="whitespace-pre-wrap break-words">{activeHighlight?.userNote}</p>
          </button>
        )}

        {/* Existing vocab memory badge when word is already in the user's vocabulary */}
        {popup.mode === "word" && existingVocabCard && (
          <div
            className={`rounded-xl px-2.5 py-2 border text-[11.5px] space-y-1.5 ${
              isDark
                ? "bg-white/[0.04] border-white/10 text-zinc-200"
                : "bg-black/[0.025] border-black/[0.07] text-[#1d1d1f]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                    existingVocabCard.status === "mastered" || existingVocabCard.srsStage >= 5
                      ? isDark
                        ? "bg-white/14 text-white"
                        : "bg-[#1d1d1f] text-white"
                      : existingVocabCard.srsStage > 0
                      ? isDark
                        ? "bg-[#64D2FF]/18 text-[#64D2FF]"
                        : "bg-[#0071E3]/10 text-[#0071E3]"
                      : isDark
                      ? "bg-white/10 text-zinc-300"
                      : "bg-black/[0.06] text-[#555]"
                  }`}
                >
                  {existingVocabCard.status === "mastered" || existingVocabCard.srsStage >= 5
                    ? "已掌握"
                    : existingVocabCard.srsStage > 0
                    ? `学习中 · 阶段 ${existingVocabCard.srsStage}/5`
                    : "新词"}
                </span>
                <span className={`truncate ${ts.muted}`}>
                  复习 {existingVocabCard.reviewCount} 次 ·{" "}
                  {describeReviewSchedule(existingVocabCard.nextReviewAt, existingVocabCard.status)}
                </span>
              </div>
              {onOpenWordInVocab && (
                <button
                  type="button"
                  onClick={() => {
                    flushNoteIfDirty();
                    stopOxfordAudio();
                    onOpenWordInVocab(existingVocabCard.lemma);
                  }}
                  className="inline-flex items-center gap-0.5 text-[#0071E3] hover:underline font-medium shrink-0"
                >
                  打开词卡 <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
            {existingVocabCard.personalNote && (
              <p
                className={`pl-2 border-l-2 text-[11.5px] leading-snug whitespace-pre-wrap break-words ${
                  isDark
                    ? "border-white/20 text-zinc-300"
                    : "border-black/20 text-[#3a3a3e]"
                }`}
              >
                {existingVocabCard.personalNote}
              </p>
            )}
          </div>
        )}

        {popup.sourceTab === "explain" ? (
          popup.explainLoading ? (
            <div
              className={`py-6 flex items-center justify-center gap-2 ${ts.muted} text-[12.5px]`}
            >
              <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
              <span>正在解释…</span>
            </div>
          ) : popup.explainText ? (
            <div className="space-y-2.5">
              <div className="ai-markdown text-[12.5px] leading-relaxed">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{popup.explainText}</ReactMarkdown>
              </div>
              {aiReady && (
                <button
                  type="button"
                  onClick={() => onRunAIExplain(popup)}
                  className="text-[11.5px] text-[#0071E3] hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> 重新解释
                </button>
              )}
            </div>
          ) : !aiReady ? (
            configPrompt(
              "连接 AI 后查看讲解",
              "在设置中连接 AI 服务后，可以用通俗的例子和类比解释词句。"
            )
          ) : (
            <button
              type="button"
              onClick={() => onRunAIExplain(popup)}
              className="apple-btn-primary w-full"
            >
              解释这段内容
            </button>
          )
        ) : popup.mode === "word" && popup.sourceTab === "dict" ? (
          popup.dictLoading && !popup.dictResult ? (
            <div
              className={`py-6 flex items-center justify-center gap-2 ${ts.muted} text-[12.5px]`}
            >
              <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
              <span>查询中…</span>
            </div>
          ) : popup.dictResult?.found ? (
            <div className="space-y-3">
              {/* Oxford HKOUP primary view (no redundant ECDICT foldout!) */}
              {oxfordInitial && currentOxford ? (
                <OxfordEntryPanel
                  key={oxfordInitial.word}
                  initialEntry={oxfordInitial}
                  entry={currentOxford}
                  isDark={isDark}
                  playingKey={playingKey}
                  onPlayAudio={playOxfordAudio}
                  onEntryChange={(next) => {
                    stopOxfordAudio();
                    onActiveOxfordChange(next);
                  }}
                  onOpenImage={onOpenImage}
                  onPickSenseMeaning={onUpdateVocabMeaning}
                  onSpeakText={(text) => {
                    stopOxfordAudio();
                    onSpeakOnce(text);
                  }}
                />
              ) : (
                /* Built-in ECDICT fallback for guests or rare unindexed words */
                <>
                  {(popup.dictResult.oxford3000 ||
                    (popup.dictResult.collinsStars || 0) > 0 ||
                    (popup.dictResult.examTags && popup.dictResult.examTags.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {popup.dictResult.oxford3000 && (
                        <span className="apple-pill-tag">牛津 3000</span>
                      )}
                      {(popup.dictResult.collinsStars || 0) > 0 && (
                        <span className="apple-pill-tag">
                          柯林斯 {"★".repeat(popup.dictResult.collinsStars || 0)}
                        </span>
                      )}
                      {popup.dictResult.examTags?.slice(0, 3).map((t) => (
                        <span key={t} className="apple-pill-tag">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}

                  {popup.dictResult.chineseMeanings && popup.dictResult.chineseMeanings.length > 0 ? (
                    <div className={`p-2.5 rounded-xl space-y-1 ${ts.subtleCard}`}>
                      {popup.dictResult.chineseMeanings.slice(0, 4).map((m, i) => (
                        <div key={i} className={`text-[13px] leading-relaxed ${ts.title}`}>
                          {m}
                        </div>
                      ))}
                    </div>
                  ) : popup.dictResult.senses[0]?.definition ? (
                    <p className={`text-[13px] leading-relaxed ${ts.title}`}>
                      {popup.dictResult.senses[0].definition}
                    </p>
                  ) : null}

                  {((popup.dictResult.englishDefinitions &&
                    popup.dictResult.englishDefinitions.length > 0) ||
                    popup.dictResult.senses.some((s) => s.examples.length > 0)) && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowDictDetails((v) => !v)}
                        className={`w-full py-1.5 px-2.5 rounded-lg text-[11.5px] font-medium flex items-center justify-between ${ts.subtleCard} ${ts.muted}`}
                      >
                        <span>{showDictDetails ? "收起英英释义与例句" : "英英释义与例句"}</span>
                        {showDictDetails ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {showDictDetails && (
                        <div className="space-y-2.5 pt-0.5">
                          {popup.dictResult.englishDefinitions &&
                            popup.dictResult.englishDefinitions.length > 0 && (
                              <div className="space-y-1">
                                {popup.dictResult.englishDefinitions.slice(0, 2).map((d, i) => (
                                  <div key={i} className={`text-[12px] leading-relaxed ${ts.muted}`}>
                                    • {d}
                                  </div>
                                ))}
                              </div>
                            )}

                          {popup.dictResult.senses.some((s) => s.examples.length > 0) && (
                            <div className={`space-y-2 pt-1.5 border-t ${ts.border}`}>
                              {popup.dictResult.senses.slice(0, 4).map((s, sIdx) => (
                                <div key={sIdx} className="space-y-1">
                                  <div className={`text-[12.5px] leading-relaxed ${ts.body}`}>
                                    {s.marker && (
                                      <span className={`mr-1.5 italic ${ts.muted}`}>
                                        {s.marker}
                                      </span>
                                    )}
                                    {s.definition}
                                  </div>
                                  {s.examples.map((ex, exIdx) => (
                                    <div
                                      key={exIdx}
                                      className={`pl-3 text-[11.5px] leading-relaxed border-l-2 ${
                                        isDark ? "border-white/15" : "border-black/10"
                                      } ${ts.muted}`}
                                    >
                                      {ex}
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Optional local drop-in MDX dictionaries */}
              {popup.dictResult.mdxEntries && popup.dictResult.mdxEntries.length > 0 && (
                <div className={`rounded-xl border overflow-hidden ${ts.border}`}>
                  <div
                    className={`px-2.5 py-1.5 border-b ${ts.border} flex items-center justify-between gap-2`}
                  >
                    <div className="flex items-center gap-1 flex-wrap min-w-0">
                      {popup.dictResult.mdxEntries.map((entry, idx) => (
                        <button
                          key={entry.dictId}
                          type="button"
                          onClick={() => {
                            setActiveMdxIdx(idx);
                            setShowMdxPanel(true);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium truncate max-w-[140px] transition-colors ${
                            activeMdxIdx === idx
                              ? isDark
                                ? "bg-white/16 text-white"
                                : "bg-[#1d1d1f] text-white"
                              : `${ts.muted} hover:bg-current/[0.07]`
                          }`}
                          title={entry.dictName}
                        >
                          {entry.dictName}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMdxPanel((v) => !v)}
                      className={`text-[11px] ${ts.muted} shrink-0`}
                    >
                      {showMdxPanel ? "收起" : "展开"}
                    </button>
                  </div>
                  {showMdxPanel &&
                    (() => {
                      const activeEntry =
                        popup.dictResult.mdxEntries[activeMdxIdx] ||
                        popup.dictResult.mdxEntries[0];
                      if (!activeEntry) return null;
                      const srcDoc = `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:8px 10px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:12.5px;line-height:1.55;color:${isDark ? "#e4e4e7" : "#1d1d1f"};background:${isDark ? "#1c1c1e" : "#fff"};color-scheme:${isDark ? "dark" : "light"};word-break:break-word;}img{max-width:100%;height:auto;}a{color:${isDark ? "#64d2ff" : "#0071e3"};text-decoration:none;}${activeEntry.css || ""}</style></head><body>${activeEntry.html}</body></html>`;
                      return (
                        <iframe
                          key={`${activeEntry.dictId}-${activeEntry.matchedWord}-${isDark ? "dark" : "light"}`}
                          title={activeEntry.dictName}
                          sandbox=""
                          srcDoc={srcDoc}
                          className={`w-full h-44 border-0 block ${isDark ? "bg-[#1c1c1e]" : "bg-white"}`}
                        />
                      );
                    })()}
                </div>
              )}

              {!popup.result && aiReady && (
                <button
                  type="button"
                  onClick={() => onRunAILookup(popup)}
                  disabled={popup.loading}
                  className="w-full text-left text-[12px] text-[#0071E3] hover:underline pt-0.5"
                >
                  查看本句语境翻译 →
                </button>
              )}
              {popup.result && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePopup((p) => (p ? { ...p, sourceTab: "ai" } : null))
                  }
                  className={`w-full text-left px-2.5 py-2 rounded-xl ${ts.subtleCard} text-[11.5px] flex items-center justify-between gap-2`}
                >
                  <span className="truncate">
                    <span className={ts.muted}>本句语境：</span>
                    {popup.result.translation}
                  </span>
                  <span className="text-[#0071E3] font-medium shrink-0">查看</span>
                </button>
              )}
            </div>
          ) : (
            <div className={`py-4 text-center space-y-3 ${ts.muted}`}>
              <p className="text-[12.5px]">词典中未收录「{popup.selectedText}」</p>
              {aiReady ? (
                <button
                  type="button"
                  onClick={() => onRunAILookup(popup)}
                  className="apple-btn-primary !py-1.5 !px-4 !text-[12px]"
                >
                  用 AI 解析
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    handleCloseWithFlush();
                    onOpenSettings();
                  }}
                  className="apple-btn !py-1.5 !px-4 !text-[12px]"
                >
                  连接 AI
                </button>
              )}
            </div>
          )
        ) : popup.sourceTab === "ai" ? (
          popup.loading ? (
            <div className={`py-3 space-y-3 text-[12.5px] ${ts.muted}`}>
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                <span>正在解析语境…</span>
              </div>
              {popup.dictResult?.found && popup.dictResult.chineseMeanings?.[0] && (
                <p className={`p-2.5 rounded-xl ${ts.subtleCard} ${ts.title}`}>
                  {popup.dictResult.chineseMeanings[0]}
                </p>
              )}
            </div>
          ) : popup.error ? (
            <div className="space-y-2.5">
              <p className={`text-[12.5px] ${ts.body}`}>{popup.error}</p>
              <div className="flex items-center gap-2">
                {aiReady ? (
                  <button
                    type="button"
                    onClick={() => onRunAILookup(popup)}
                    className="apple-btn !py-1.5 !px-3 !text-[12px]"
                  >
                    重试
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseWithFlush();
                      onOpenSettings();
                    }}
                    className="apple-btn-primary !py-1.5 !px-3 !text-[12px]"
                  >
                    去设置
                  </button>
                )}
              </div>
            </div>
          ) : popup.result ? (
            <div className="space-y-2.5">
              <p className={`text-[13.5px] font-medium leading-relaxed ${ts.title}`}>
                {popup.activeCardTab === "phrase" && popup.result.phraseMeaning
                  ? popup.result.phraseMeaning
                  : popup.result.translation}
              </p>
              {popup.activeCardTab === "phrase" &&
                popup.result.translation &&
                popup.result.phraseMeaning && (
                  <p className={`text-[12.5px] leading-relaxed ${ts.muted}`}>
                    单词：{popup.result.translation}
                  </p>
                )}
              {popup.result.grammarNote && (
                <p
                  className={`text-[12px] leading-relaxed p-2.5 rounded-xl ${ts.subtleCard} ${ts.muted}`}
                >
                  {popup.result.grammarNote}
                </p>
              )}
              {popup.result.synonyms && popup.result.synonyms.length > 0 && (
                <p className={`text-[11.5px] ${ts.muted}`}>
                  近义：{popup.result.synonyms.join(" · ")}
                </p>
              )}
              {popup.result.collocations && popup.result.collocations.length > 0 && (
                <p className={`text-[11.5px] ${ts.muted}`}>
                  搭配：{popup.result.collocations.join(" · ")}
                </p>
              )}
            </div>
          ) : !aiReady ? (
            configPrompt(
              popup.mode === "word" ? "连接 AI 后查看语境解析" : "连接 AI 后翻译并拆解句子",
              popup.mode === "word"
                ? "在设置中填入 API Key 后，可结合当前原句给出准确释义与搭配分析。"
                : "在设置中填入 API Key 后，可翻译该句并分析语法结构。你也可以直接标色或收藏该句。"
            )
          ) : (
            <div className="py-2 space-y-3">
              <p className={`text-[12.5px] leading-relaxed ${ts.muted}`}>
                {popup.mode === "word"
                  ? "结合当前句子分析词义、短语与语法。"
                  : "翻译这句话并拆解长难句结构。"}
              </p>
              <button
                type="button"
                onClick={() => onRunAILookup(popup)}
                className="apple-btn-primary w-full"
              >
                {popup.mode === "word" ? "解析本句语境" : "翻译与拆解"}
              </button>
            </div>
          )
        ) : null}

        {/* Other contexts: quiet collapsible list */}
        {popup.mode === "word" && popup.otherContexts.length > 0 && (
          <div className={`pt-2 border-t ${ts.border}`}>
            <button
              type="button"
              onClick={() =>
                onUpdatePopup((p) =>
                  p ? { ...p, showOtherContexts: !p.showOtherContexts } : null
                )
              }
              className={`w-full py-1 flex items-center justify-between text-[11.5px] ${ts.muted}`}
            >
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <History className="w-3 h-3" />
                其他语境 ({popup.otherContexts.length})
              </span>
              {popup.showOtherContexts ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {popup.showOtherContexts && (
              <div className="mt-2 space-y-2">
                {popup.otherContexts.map((ctx) => (
                  <div key={ctx.id} className={`p-2.5 rounded-xl space-y-1 ${ts.subtleCard}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10.5px] truncate ${ts.muted}`}>
                        {ctx.isSameDoc
                          ? `本文第 ${ctx.paragraphIndex + 1} 段`
                          : `《${ctx.docTitle}》`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          flushNoteIfDirty();
                          onJumpToSource(
                            ctx.documentId,
                            ctx.paragraphIndex,
                            ctx.highlightId || "",
                            ctx.selectedText
                          );
                          onClose();
                        }}
                        className="text-[11px] font-medium text-[#0071E3] shrink-0"
                      >
                        定位
                      </button>
                    </div>
                    {ctx.translation && (
                      <div className={`text-[12px] font-medium ${ts.title}`}>
                        {ctx.translation}
                      </div>
                    )}
                    {ctx.contextSentence && (
                      <div className={`text-[11px] leading-relaxed line-clamp-2 ${ts.muted}`}>
                        {ctx.contextSentence}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Footer */}
      <div className={`shrink-0 px-3.5 py-2.5 border-t ${ts.border} space-y-1`}>
        <div className="flex items-center gap-2">
          {popup.mode === "word" ? (
            <button
              type="button"
              onClick={onSaveAsWord}
              disabled={popup.dictLoading && !popup.dictResult && !popup.result}
              title={
                popupAlreadyInVocab
                  ? isPhraseTarget
                    ? `词组「${saveTarget.text}」已在单词本，点击记录此语境`
                    : `「${saveTarget.text}」已在单词本，点击记录此语境`
                  : isPhraseTarget
                  ? `按词组保存「${saveTarget.text}」`
                  : `加入单词本「${saveTarget.text}」`
              }
              className="apple-btn-primary flex-1 min-w-0 !py-2 !text-[12.5px] disabled:opacity-40"
            >
              <BookA className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {popupAlreadyInVocab
                  ? isPhraseTarget
                    ? "已存词组 · 记录此语境"
                    : "已在单词本 · 记录此语境"
                  : isPhraseTarget
                  ? `存为词组 · ${saveTarget.text}`
                  : `加入单词本 · ${saveTarget.text}`}
              </span>
            </button>
          ) : activeHighlight ? (
            <button
              type="button"
              onClick={() => setShowNoteEditor((v) => !v)}
              className="apple-btn flex-1 !py-2 !text-[12.5px]"
            >
              <Check className="w-3.5 h-3.5 text-[#0071E3]" />
              {activeHighlightMark ? "已标色 · 写批注" : "已收藏句子 · 写批注"}
            </button>
          ) : (
            <button
              type="button"
              onClick={onSaveAsSentence}
              className="apple-btn-primary flex-1 !py-2 !text-[12.5px]"
            >
              <Quote className="w-3.5 h-3.5" />
              收藏句子
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              flushNoteIfDirty();
              stopOxfordAudio();
              onAskAI(popup.selectedText);
            }}
            className="apple-btn !py-2 !px-3 !text-[12.5px]"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" /> 提问
          </button>
        </div>

        {popup.savedTag && (
          <div className="text-[11.5px] text-[#0071E3] flex items-center gap-1 font-medium">
            <Check className="w-3.5 h-3.5 shrink-0" /> {popup.savedTag}
          </div>
        )}
      </div>
    </div>
  );
}
