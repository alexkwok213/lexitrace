"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Loader2, Square, Volume2 } from "lucide-react";
import type { OxfordEntry } from "@/lib/hkoup";
import { fetchOxfordEditionCached } from "@/lib/dict-client-cache";
import {
  OXFORD_EDITION_LABELS,
  getVisibleOxfordEditions,
  groupSensesByLabel,
  oxfordAudioAccent,
  oxfordMediaUrl,
} from "@/lib/oxford-ui";

export interface OxfordEntryPanelProps {
  initialEntry: OxfordEntry;
  entry: OxfordEntry;
  isDark?: boolean;
  playingKey: string;
  onPlayAudio: (key: string) => void;
  onEntryChange: (next: OxfordEntry) => void;
  onOpenImage?: (url: string, alt: string) => void;
  onPickSenseMeaning?: (meaning: string) => void;
  onSpeakText?: (text: string) => void;
  onSpeakSlowText?: (text: string) => void;
}

export function OxfordEntryPanel({
  initialEntry,
  entry,
  isDark = false,
  playingKey,
  onPlayAudio,
  onEntryChange,
  onOpenImage,
  onPickSenseMeaning,
  onSpeakText,
  onSpeakSlowText,
}: OxfordEntryPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expandedImage, setExpandedImage] = useState("");
  const [copiedExampleKey, setCopiedExampleKey] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  function speakSlowExample(text: string) {
    if (onSpeakSlowText) {
      onSpeakSlowText(text);
      return;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.7;
      window.speechSynthesis.speak(u);
    } else {
      onSpeakText?.(text);
    }
  }

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  async function loadEdition(edition: string) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    setExpandedImage("");
    try {
      const next = await fetchOxfordEditionCached(entry.word, edition, {
        signal: controller.signal,
      });
      if (!next) throw new Error();
      if (controller.signal.aborted) return;
      onEntryChange({
        ...next,
        relatedHeadword: next.relatedHeadword || entry.relatedHeadword,
      });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        return;
      }
      setError("该词典暂时无法加载，请重新选择。");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  async function loadRelatedHeadword(targetWord: string) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    setExpandedImage("");
    try {
      const query = new URLSearchParams({ word: targetWord, full: "1" });
      const res = await fetch("/api/dictionary?" + query, { signal: controller.signal });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const next: OxfordEntry | undefined = data?.oxford;
      if (!next) throw new Error();
      if (controller.signal.aborted) return;
      onEntryChange(next);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        return;
      }
      setError("原形词条暂时无法加载，请重试。");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  const groups = groupSensesByLabel(entry.senses);
  const visibleEditions = getVisibleOxfordEditions(entry.editions, entry.edition);
  const isSwitchedHeadword =
    entry.word.toLowerCase() !== initialEntry.word.toLowerCase();
  const isExpanded = entry !== initialEntry && !isSwitchedHeadword;
  const related = !isSwitchedHeadword ? entry.relatedHeadword : undefined;
  const relatedBookCount = related
    ? getVisibleOxfordEditions(related.editions).length
    : 0;

  return (
    <section aria-label="牛津词典" className="space-y-3 text-[13px] leading-relaxed break-words">
      {/* Horizontal pill edition bar (always shows current source book) */}
      <div
        role="tablist"
        aria-label="选择牛津词典"
        onKeyDown={(e) => {
          if (visibleEditions.length < 2 || busy) return;
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const curIdx = Math.max(0, visibleEditions.indexOf(entry.edition));
          const nextIdx =
            (curIdx + (e.key === "ArrowRight" ? 1 : -1) + visibleEditions.length) %
            visibleEditions.length;
          const targetEd = visibleEditions[nextIdx];
          if (
            !isSwitchedHeadword &&
            targetEd === initialEntry.edition &&
            isExpanded &&
            entry.edition !== targetEd
          ) {
            setError("");
            onEntryChange(initialEntry);
          } else if (targetEd !== entry.edition) {
            loadEdition(targetEd);
          }
        }}
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5"
      >
        {visibleEditions.map((ed) => {
            const active = entry.edition === ed;
            const meta = OXFORD_EDITION_LABELS[ed];
            return (
              <button
                key={ed}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={busy}
                title={meta?.full || ed}
                onClick={() => {
                  if (
                    !isSwitchedHeadword &&
                    ed === initialEntry.edition &&
                    isExpanded &&
                    entry.edition !== ed
                  ) {
                    setError("");
                    onEntryChange(initialEntry);
                  } else if (ed !== entry.edition) {
                    loadEdition(ed);
                  }
                }}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 cursor-pointer ${
                  active
                    ? isDark
                      ? "bg-white text-[#1d1d1f]"
                      : "bg-[#1d1d1f] text-white"
                    : isDark
                    ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
                    : "bg-black/[0.045] text-[#48484c] hover:bg-black/[0.085]"
                } disabled:opacity-50`}
              >
                {meta?.short || ed}
              </button>
            );
          })}
        {visibleEditions.length === 1 ? (
          <span className={`text-[11px] ml-1 shrink-0 ${isDark ? "text-zinc-500" : "text-[#86868b]"}`}>
            仅此词典收录
          </span>
        ) : null}
        {entry.senses.length > 0 && (
          <span className={`ml-auto pl-1.5 text-[11px] tabular-nums shrink-0 ${isDark ? "text-zinc-500" : "text-[#86868b]"}`}>
            {entry.senses.length} 条义项
          </span>
        )}
      </div>

      {/* 1-click switcher between inflected headword (e.g. shipping) and richer base lemma (e.g. ship) */}
      {related && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12px] ${
            isDark
              ? "bg-white/[0.04] text-zinc-300 border border-white/8"
              : "bg-[#f5f5f7] text-[#48484c] border border-black/[0.05]"
          }`}
        >
          <span className="truncate">
            查看原形词条{" "}
            <strong className={isDark ? "text-zinc-100" : "text-[#1d1d1f]"}>
              {related.word}
            </strong>
            {relatedBookCount > 0 && (
              <span className="opacity-65 ml-1">（{relatedBookCount} 本词典）</span>
            )}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => loadRelatedHeadword(related.word)}
            className="shrink-0 font-medium text-[#0071E3] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1 disabled:opacity-50 cursor-pointer"
          >
            切换 →
          </button>
        </div>
      )}

      {isSwitchedHeadword && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12px] ${
            isDark
              ? "bg-[#0071E3]/12 text-[#8cc4ff] border border-[#0071E3]/25"
              : "bg-[#0071E3]/[0.07] text-[#005bb5] border border-[#0071E3]/15"
          }`}
        >
          <span className="truncate">
            正在查看原形词条 <strong className="tracking-[-0.015em]">{entry.word}</strong>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError("");
              setExpandedImage("");
              onEntryChange(initialEntry);
            }}
            className="shrink-0 font-medium text-[#0071E3] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1 disabled:opacity-50 cursor-pointer"
          >
            ← 返回 {initialEntry.word}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className={`text-[12px] ${isDark ? "text-[#FF453A]" : "text-[#D70015]"}`}>
          {error}
        </p>
      )}

      {busy && (
        <div role="status" className="flex items-center gap-1.5 text-[12px] opacity-65 py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
          <span>正在加载词条…</span>
        </div>
      )}

      {/* POS-grouped senses */}
      <div className="space-y-3">
        {groups.map((group, gIdx) => (
          <div key={`${group.label}-${gIdx}`} className="space-y-2">
            {group.label && (
              <div className="flex items-center gap-2 pt-0.5">
                <span
                  className={`font-serif-reading italic text-[12px] font-medium tracking-wide ${
                    isDark ? "text-zinc-400" : "text-[#6e6e73]"
                  }`}
                >
                  {group.label}
                </span>
                <span className={`flex-1 h-px ${isDark ? "bg-white/8" : "bg-black/[0.06]"}`} />
              </div>
            )}

            <div className="space-y-2.5">
              {group.items.map(({ index, sense }) => {
                const senseMeaning = (sense.zh || sense.en || "").trim();
                return (
                <div key={index} className="space-y-1 group/sense">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium leading-snug flex-1 min-w-0">
                      <span className="opacity-45 mr-1.5 tabular-nums text-[12px]">{index}.</span>
                      <span>{sense.zh || sense.en}</span>
                    </p>
                    {onPickSenseMeaning && senseMeaning && (
                      <button
                        type="button"
                        onClick={() => onPickSenseMeaning(senseMeaning)}
                        className={`shrink-0 text-[11px] font-medium hover:underline opacity-70 sm:opacity-0 sm:group-hover/sense:opacity-100 focus:opacity-100 transition-opacity cursor-pointer pt-0.5 ${
                          isDark ? "text-[#64D2FF]" : "text-[#0071E3]"
                        }`}
                        title="将此义项设为我的释义"
                      >
                        设为释义
                      </button>
                    )}
                  </div>
                  {sense.zh && sense.en && (
                    <p className="pl-4 font-serif-reading text-[13px] opacity-75 leading-snug">{sense.en}</p>
                  )}
                  {sense.examples.length > 0 && (
                    <div className="pl-4 space-y-1.5 pt-0.5">
                      {sense.examples.map((ex, j) => {
                        const exKey = `${index}-${j}`;
                        const isCopied = copiedExampleKey === exKey;
                        return (
                        <div
                          key={j}
                          className={`border-l pl-2.5 text-[12.5px] leading-snug space-y-0.5 group/ex ${
                            isDark ? "border-white/15" : "border-black/[0.12]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="flex-1 min-w-0 font-serif-reading text-[13px]">{ex.en}</p>
                            <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                              {ex.audio.length > 0 ? (
                                ex.audio.map((key) => {
                                  const accent = oxfordAudioAccent(key);
                                  const active = playingKey === key;
                                  const Icon = active ? Square : Volume2;
                                  const name = `例句${accent ? accent + "式" : ""}发音`;
                                  return (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() => onPlayAudio(key)}
                                      aria-label={name}
                                      title={name}
                                      aria-pressed={active}
                                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 cursor-pointer ${
                                        active
                                          ? "bg-[#0071E3] text-white"
                                          : isDark
                                          ? "text-zinc-400 hover:bg-white/10 hover:text-[#64D2FF]"
                                          : "text-[#86868b] hover:bg-current/[0.07] hover:text-[#0071E3]"
                                      }`}
                                    >
                                      <Icon size={11} />
                                      {accent}
                                    </button>
                                  );
                                })
                              ) : onSpeakText && ex.en ? (
                                <button
                                  type="button"
                                  onClick={() => onSpeakText(ex.en)}
                                  aria-label="朗读例句"
                                  title="系统朗读例句"
                                  className={`p-1 rounded transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 cursor-pointer ${
                                    isDark
                                      ? "text-zinc-400 hover:bg-white/10 hover:text-[#64D2FF]"
                                      : "text-[#86868b] hover:bg-current/[0.07] hover:text-[#0071E3]"
                                  }`}
                                >
                                  <Volume2 size={12} />
                                </button>
                              ) : null}
                              {ex.en && (
                                <button
                                  type="button"
                                  onClick={() => speakSlowExample(ex.en)}
                                  aria-label="0.7倍慢速朗读例句"
                                  title="0.7× 慢速跟读例句"
                                  className={`rounded px-1 py-0.5 text-[10px] font-medium tabular-nums transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 cursor-pointer opacity-75 sm:opacity-0 sm:group-hover/ex:opacity-100 focus:opacity-100 ${
                                    isDark
                                      ? "text-zinc-400 hover:bg-white/10 hover:text-[#64D2FF]"
                                      : "text-[#86868b] hover:bg-current/[0.07] hover:text-[#0071E3]"
                                  }`}
                                >
                                  0.7×
                                </button>
                              )}
                              {ex.en && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const payload = ex.zh ? `${ex.en}\n${ex.zh}` : ex.en;
                                    navigator.clipboard?.writeText(payload).catch(() => {});
                                    setCopiedExampleKey(exKey);
                                    setTimeout(() => {
                                      setCopiedExampleKey((cur) => (cur === exKey ? "" : cur));
                                    }, 1400);
                                  }}
                                  aria-label={isCopied ? "已复制例句" : "复制例句"}
                                  title="复制例句"
                                  className={`p-1 rounded transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 cursor-pointer ${
                                    isCopied
                                      ? isDark
                                        ? "text-[#64D2FF]"
                                        : "text-[#0071E3]"
                                      : isDark
                                      ? "text-zinc-400 hover:bg-white/10 hover:text-zinc-200 opacity-75 sm:opacity-0 sm:group-hover/ex:opacity-100 focus:opacity-100"
                                      : "text-[#86868b] hover:bg-current/[0.07] hover:text-[#1d1d1f] opacity-75 sm:opacity-0 sm:group-hover/ex:opacity-100 focus:opacity-100"
                                  }`}
                                >
                                  {isCopied ? <Check size={11} /> : <Copy size={11} />}
                                </button>
                              )}
                            </div>
                          </div>
                          {ex.zh && <p className="opacity-65 text-[12px]">{ex.zh}</p>}
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Illustrations */}
      {entry.images.length > 0 && (
        <div className="space-y-2 pt-0.5">
          {entry.images.map((key) => {
            const url = oxfordMediaUrl(key);
            const alt = `${entry.word} 词典插图`;
            const isZoomed = expandedImage === key;
            return (
              <button
                key={key}
                type="button"
                className={`block w-full rounded-xl overflow-hidden border transition-all ${
                  isDark ? "border-white/10 bg-white/95" : "border-black/[0.06] bg-white"
                }`}
                aria-expanded={isZoomed}
                onClick={() => {
                  if (onOpenImage && isZoomed) {
                    onOpenImage(url, alt);
                  } else {
                    setExpandedImage(isZoomed ? "" : key);
                  }
                }}
                title={isZoomed ? "点击查看大图" : "展开插图"}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  loading="lazy"
                  src={url}
                  alt={alt}
                  className={`w-full object-contain ${
                    isZoomed ? "max-h-72 cursor-zoom-out" : "max-h-32 cursor-zoom-in"
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Expand all / collapse toggle */}
      {entry.more ? (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0071E3] hover:underline pt-0.5 disabled:opacity-50"
          disabled={busy}
          onClick={() => loadEdition(entry.edition)}
        >
          展开全部释义与例句 <ChevronDown size={14} />
        </button>
      ) : (
        isExpanded && initialEntry.more && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0071E3] hover:underline pt-0.5 disabled:opacity-50"
            disabled={busy}
            onClick={() => {
              setExpandedImage("");
              setError("");
              onEntryChange(initialEntry);
            }}
          >
            返回简明词条 <ChevronUp size={14} />
          </button>
        )
      )}
    </section>
  );
}
