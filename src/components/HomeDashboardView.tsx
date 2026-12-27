"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Library,
  Plus,
  Flame,
  Sparkles,
  ChevronRight,
  CheckCircle2,
  Circle,
  Clock,
  BookA,
  FileText,
  Trophy,
  Compass,
  Award,
  ArrowUpRight,
  Zap,
  Search,
  RefreshCw,
  Quote,
  Lightbulb,
} from "lucide-react";
import {
  computeReaderStats,
  extractVocabProfileInput,
  formatCompactCount,
  formatReadingDuration,
  formatRelativeTime,
  type RadarAttribute,
  type VocabProfileResponse,
} from "@/lib/reader-stats";
import { pickDailyResurfaceItems } from "@/lib/knowledge-links";
import type { NavTab } from "./Sidebar";
import type { KnowledgeState } from "@/lib/types";

interface HomeDashboardViewProps {
  state: KnowledgeState;
  userEmail: string | null;
  userUsername?: string | null;
  storageMode: "supabase" | "local" | "browser";
  onOpenDoc: (docId: string) => void;
  onNavigateTab: (tab: NavTab) => void;
  onQuickImport: () => void;
  onOpenCategory?: (category: string) => void;
  onOpenExamBand?: (band: {
    id: string;
    label: string;
    shortLabel: string;
    words: string[];
  }) => void;
  onJumpToSource?: (
    docId: string,
    paragraphIndex: number,
    highlightId: string,
    selectedText: string
  ) => void;
  onOpenGlobalSearch?: () => void;
  onOpenAskLibrary?: () => void;
  onOpenConcept?: (title: string) => void;
}

let cachedVocabProfileEntry: {
  fingerprint: string;
  data: VocabProfileResponse;
} | null = null;

const BAND_COLORS: Record<
  string,
  { bar: string; learning: string; badgeBg: string; badgeText: string }
> = {
  oxford3000: {
    bar: "#0071E3",
    learning: "rgba(0, 113, 227, 0.24)",
    badgeBg: "rgba(0, 113, 227, 0.1)",
    badgeText: "#0071E3",
  },
  cet4: {
    bar: "#34C759",
    learning: "rgba(52, 199, 89, 0.25)",
    badgeBg: "rgba(52, 199, 89, 0.12)",
    badgeText: "#1f8e3d",
  },
  cet6: {
    bar: "#0EA5E9",
    learning: "rgba(14, 165, 233, 0.25)",
    badgeBg: "rgba(14, 165, 233, 0.12)",
    badgeText: "#0369a1",
  },
  ky: {
    bar: "#6366F1",
    learning: "rgba(99, 102, 241, 0.25)",
    badgeBg: "rgba(99, 102, 241, 0.12)",
    badgeText: "#4f46e5",
  },
  ielts: {
    bar: "#8B5CF6",
    learning: "rgba(139, 92, 246, 0.25)",
    badgeBg: "rgba(139, 92, 246, 0.12)",
    badgeText: "#7c3aed",
  },
  toefl: {
    bar: "#F59E0B",
    learning: "rgba(245, 158, 11, 0.26)",
    badgeBg: "rgba(245, 158, 11, 0.14)",
    badgeText: "#b45309",
  },
  gre: {
    bar: "#EC4899",
    learning: "rgba(236, 72, 153, 0.24)",
    badgeBg: "rgba(236, 72, 153, 0.12)",
    badgeText: "#be185d",
  },
};

function RadarChart({ attributes }: { attributes: RadarAttribute[] }) {
  const size = 236;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 76;
  const rings = [0.25, 0.5, 0.75, 1];
  const n = attributes.length;

  const pointAt = (index: number, ratio: number) => {
    const angle = (Math.PI * 2 * index) / n - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * radius * ratio,
      y: cy + Math.sin(angle) * radius * ratio,
    };
  };

  const polygonPoints = attributes
    .map((attr, idx) => {
      const r = Math.max(0.12, attr.score / 100);
      const p = pointAt(idx, r);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-full max-w-[244px] mx-auto select-none overflow-visible"
      role="img"
      aria-label="精读六维能力雷达图"
    >
      <defs>
        <linearGradient id="lexiRadarFill" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0071E3" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#5E5CE6" stopOpacity="0.16" />
        </linearGradient>
      </defs>

      {/* Concentric hexagon rings */}
      {rings.map((ring) => {
        const pts = Array.from({ length: n }, (_, i) => {
          const p = pointAt(i, ring);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }).join(" ");
        return (
          <polygon
            key={ring}
            points={pts}
            fill={ring === 1 ? "rgba(0,0,0,0.015)" : "none"}
            stroke="rgba(0,0,0,0.08)"
            strokeWidth={ring === 1 ? 1.2 : 0.8}
          />
        );
      })}

      {/* Spokes */}
      {attributes.map((attr, i) => {
        const p = pointAt(i, 1);
        return (
          <line
            key={attr.key}
            x1={cx}
            y1={cy}
            x2={p.x}
            y2={p.y}
            stroke="rgba(0,0,0,0.07)"
            strokeWidth={0.8}
          />
        );
      })}

      {/* Filled stat area */}
      <polygon
        points={polygonPoints}
        fill="url(#lexiRadarFill)"
        stroke="#0071E3"
        strokeWidth={2}
        strokeLinejoin="round"
      />

      {/* Vertices + Labels */}
      {attributes.map((attr, i) => {
        const r = Math.max(0.12, attr.score / 100);
        const vp = pointAt(i, r);
        const lp = pointAt(i, 1.32);
        return (
          <g key={attr.key}>
            <circle
              cx={vp.x}
              cy={vp.y}
              r={3.4}
              fill="#ffffff"
              stroke="#0071E3"
              strokeWidth={2}
            />
            <text
              x={lp.x}
              y={lp.y - 3}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-[#1d1d1f] text-[11px] font-medium"
            >
              {attr.label}
            </text>
            <text
              x={lp.x}
              y={lp.y + 10}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-[#0071E3] text-[10.5px] font-semibold tabular-nums"
            >
              {attr.score}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function HomeDashboardView({
  state,
  userEmail,
  userUsername,
  storageMode,
  onOpenDoc,
  onNavigateTab,
  onQuickImport,
  onOpenCategory,
  onOpenExamBand,
  onJumpToSource,
  onOpenGlobalSearch,
  onOpenAskLibrary,
  onOpenConcept,
}: HomeDashboardViewProps) {
  const stats = useMemo(() => computeReaderStats(state), [state]);
  const [resurfaceSeed, setResurfaceSeed] = useState(0);
  const todayKey = new Date().toISOString().slice(0, 10);
  const resurfaceItems = useMemo(
    () => pickDailyResurfaceItems(state, todayKey, resurfaceSeed, 3),
    [state, todayKey, resurfaceSeed]
  );
  const profileInput = useMemo(() => extractVocabProfileInput(state), [state]);
  const profileFingerprint = useMemo(
    () =>
      `${profileInput.masteredWords.length}:${profileInput.learningWords.length}:${profileInput.encounteredWords.length}:${profileInput.totalWordsRead}`,
    [profileInput]
  );

  const [vocabProfile, setVocabProfile] = useState<VocabProfileResponse | null>(() =>
    cachedVocabProfileEntry?.fingerprint === profileFingerprint
      ? cachedVocabProfileEntry.data
      : cachedVocabProfileEntry?.data ?? null
  );
  const [vocabLoading, setVocabLoading] = useState(
    () => cachedVocabProfileEntry?.fingerprint !== profileFingerprint
  );

  useEffect(() => {
    if (cachedVocabProfileEntry?.fingerprint === profileFingerprint) {
      setVocabProfile(cachedVocabProfileEntry.data);
      setVocabLoading(false);
      return;
    }

    let cancelled = false;
    if (!cachedVocabProfileEntry) {
      setVocabLoading(true);
    }
    fetch("/api/stats/vocab-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profileInput),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: VocabProfileResponse | null) => {
        if (!cancelled && data) {
          cachedVocabProfileEntry = { fingerprint: profileFingerprint, data };
          setVocabProfile(data);
        }
      })
      .catch(() => {
        if (!cancelled && !cachedVocabProfileEntry) setVocabProfile(null);
      })
      .finally(() => {
        if (!cancelled) setVocabLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileFingerprint]);

  const shortEmail = userEmail ? userEmail.split("@")[0] : null;
  const displayName =
    userUsername ||
    shortEmail ||
    (storageMode === "supabase" ? "精读者" : "本地精读者");
  const avatarChar = (Array.from(displayName)[0] || "L").toUpperCase();
  const primaryRecent = stats.recentDocs[0] || null;
  const completedQuests = stats.quests.filter((q) => q.done).length;

  // Group 84 heatmap days into 12 weekly columns (7 rows each)
  const heatmapWeeks = useMemo(() => {
    const weeks: typeof stats.heatmap[] = [];
    for (let i = 0; i < stats.heatmap.length; i += 7) {
      weeks.push(stats.heatmap.slice(i, i + 7));
    }
    return weeks;
  }, [stats.heatmap]);

  const heatColor = (level: 0 | 1 | 2 | 3 | 4) => {
    switch (level) {
      case 0:
        return "bg-black/[0.045]";
      case 1:
        return "bg-[#0071E3]/22";
      case 2:
        return "bg-[#0071E3]/45";
      case 3:
        return "bg-[#0071E3]/72";
      case 4:
        return "bg-[#0071E3]";
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-8 h-full">
      <div className="max-w-[1200px] mx-auto space-y-5">
        {/* 1. Hero Character Card */}
        <section className="apple-surface relative overflow-hidden p-5 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-60"
            style={{
              background:
                "radial-gradient(circle, rgba(0,113,227,0.12) 0%, rgba(94,92,230,0.05) 45%, transparent 72%)",
            }}
          />

          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            {/* Character identity + XP bar */}
            <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
              <div className="relative shrink-0">
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-[#0071E3] to-[#5E5CE6] text-white flex items-center justify-center text-[22px] sm:text-[24px] font-semibold shadow-[0_8px_24px_rgba(0,113,227,0.28)] select-none">
                  {avatarChar}
                </div>
                <span className="absolute -bottom-1.5 -right-1.5 px-2 py-0.5 rounded-full bg-[#1d1d1f] text-white text-[10.5px] font-semibold tracking-tight tabular-nums shadow-sm border border-white">
                  Lv.{stats.level}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-[#1d1d1f] truncate">
                    {displayName}
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[11.5px] font-medium">
                    <Sparkles className="w-3 h-3" />
                    {stats.title}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium tabular-nums ${
                      stats.currentStreak > 0
                        ? "bg-amber-500/12 text-amber-700"
                        : "bg-black/[0.05] text-[#6e6e73]"
                    }`}
                    title={`历史最长连续 ${stats.longestStreak} 天`}
                  >
                    <Flame className="w-3 h-3" />
                    {stats.currentStreak > 0
                      ? `连续精读 ${stats.currentStreak} 天`
                      : "今日开启连胜"}
                  </span>
                </div>

                {/* EXP Bar */}
                <div className="mt-3 max-w-md">
                  <div className="flex items-center justify-between text-[11.5px] text-[#6e6e73] mb-1.5">
                    <span className="flex items-center gap-1 font-medium text-[#3a3a3e] tabular-nums">
                      <Zap className="w-3 h-3 text-[#0071E3]" />
                      经验值 {stats.xp.toLocaleString()} XP
                    </span>
                    <span className="tabular-nums">
                      距 Lv.{stats.level + 1} 还差{" "}
                      <strong className="font-semibold text-[#1d1d1f]">
                        {Math.max(0, stats.nextLevelXp - stats.xp).toLocaleString()}
                      </strong>{" "}
                      XP
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-black/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#0071E3] to-[#5E5CE6] transition-all duration-500"
                      style={{ width: `${Math.max(4, stats.levelProgressPercent)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Action Dock */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {primaryRecent ? (
                <button
                  type="button"
                  onClick={() => onOpenDoc(primaryRecent.doc.id)}
                  className="apple-btn-primary !py-2.5 !px-4"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>继续阅读</span>
                  {primaryRecent.progressPercent > 0 && primaryRecent.progressPercent < 100 && (
                    <span className="text-white/80 text-[11.5px] tabular-nums">
                      {primaryRecent.progressPercent}%
                    </span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onQuickImport}
                  className="apple-btn-primary !py-2.5 !px-4"
                >
                  <Plus className="w-4 h-4" />
                  导入第一篇文章
                </button>
              )}

              <button
                type="button"
                onClick={onQuickImport}
                className="apple-btn !py-2.5 !px-3.5"
              >
                <Plus className="w-4 h-4 text-[#0071E3]" />
                添加文章
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab("library")}
                className="apple-btn !py-2.5 !px-3.5"
              >
                <Library className="w-4 h-4 text-[#6e6e73]" />
                <span>文库</span>
                <span className="text-[11.5px] text-[#86868b] tabular-nums">
                  {stats.totalDocs}
                </span>
              </button>
              {onOpenGlobalSearch && (
                <button
                  type="button"
                  onClick={onOpenGlobalSearch}
                  className="apple-btn !py-2.5 !px-3.5"
                  title="全局搜索文章、生词、句子与笔记 (⌘K)"
                >
                  <Search className="w-4 h-4 text-[#6e6e73]" />
                  <span>搜索</span>
                  <kbd className="text-[10.5px] text-[#86868b] font-mono bg-black/[0.04] px-1.5 py-0.5 rounded">
                    ⌘K
                  </kbd>
                </button>
              )}
              {onOpenAskLibrary && (
                <button
                  type="button"
                  onClick={onOpenAskLibrary}
                  className="apple-btn !py-2.5 !px-3.5 !text-[#0071E3] !bg-[#0071E3]/[0.08] hover:!bg-[#0071E3]/[0.14] !border-[#0071E3]/15"
                  title="跨文章向你的个人知识库提问 (⌘⇧K)"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>问知识库</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* 2. Core Stats Grid: Six-Dimensional Radar + Vocab & Exam Mastery */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 5 cols: RPG Six-Dimensional Radar & KPIs */}
          <div className="lg:col-span-5 apple-surface p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em] flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-[#0071E3]" />
                    精读六维属性
                  </h2>
                  <p className="text-[12px] text-[#86868b] mt-0.5">
                    随阅读词量、词汇掌握与深度批注动态成长
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-md bg-[#F5F5F7] text-[11px] font-medium text-[#6e6e73] tabular-nums">
                  综合{" "}
                  {Math.round(
                    stats.radar.reduce((a, b) => a + b.score, 0) / stats.radar.length
                  )}{" "}
                  分
                </span>
              </div>

              <div className="py-1">
                <RadarChart attributes={stats.radar} />
              </div>
            </div>

            {/* 2x2 Compact KPI Tiles */}
            <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-black/[0.06]">
              <button
                type="button"
                onClick={() => onNavigateTab("library")}
                className="text-left p-3 rounded-xl bg-[#F5F5F7]/80 hover:bg-[#ECECEF] transition-colors"
              >
                <div className="text-[11.5px] text-[#86868b] flex items-center justify-between">
                  <span>文库藏书</span>
                  <Library className="w-3.5 h-3.5 text-[#86868b]" />
                </div>
                <div className="mt-1 text-[18px] font-semibold text-[#1d1d1f] tabular-nums">
                  {stats.totalDocs}
                  <span className="text-[11.5px] font-normal text-[#6e6e73] ml-1">
                    篇（{stats.bookCount} 书）
                  </span>
                </div>
              </button>

              <div className="p-3 rounded-xl bg-[#F5F5F7]/80">
                <div className="text-[11.5px] text-[#86868b] flex items-center justify-between">
                  <span>累计精读词数</span>
                  <FileText className="w-3.5 h-3.5 text-[#86868b]" />
                </div>
                <div className="mt-1 text-[18px] font-semibold text-[#1d1d1f] tabular-nums">
                  {formatCompactCount(stats.totalWordsRead)}
                  <span className="text-[11.5px] font-normal text-[#6e6e73] ml-1">词</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#F5F5F7]/80">
                <div className="text-[11.5px] text-[#86868b] flex items-center justify-between">
                  <span>累计专注时长</span>
                  <Clock className="w-3.5 h-3.5 text-[#86868b]" />
                </div>
                <div className="mt-1 text-[18px] font-semibold text-[#1d1d1f] tabular-nums">
                  {formatReadingDuration(stats.totalReadingSeconds)}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab("words")}
                className="text-left p-3 rounded-xl bg-[#F5F5F7]/80 hover:bg-[#ECECEF] transition-colors"
              >
                <div className="text-[11.5px] text-[#86868b] flex items-center justify-between">
                  <span>生词本掌握</span>
                  <BookA className="w-3.5 h-3.5 text-[#86868b]" />
                </div>
                <div className="mt-1 text-[18px] font-semibold text-[#1d1d1f] tabular-nums">
                  {stats.masteredVocab}
                  <span className="text-[11.5px] font-normal text-[#6e6e73] ml-1">
                    / {stats.totalVocab} 词
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* Right 7 cols: Vocabulary Assessment & Exam Band Mastery */}
          <div className="lg:col-span-7 apple-surface p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-black/[0.06]">
                <div>
                  <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em] flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-[#0071E3]" />
                    词汇量评估与考试词表攻略
                  </h2>
                  <p className="text-[12px] text-[#86868b] mt-0.5">
                    {vocabProfile?.estimatedVocab.basisNote ||
                      "基于内置 ECDICT 词典与精读原文实时分析"}
                  </p>
                </div>

                {/* Estimated Vocab Readout */}
                <div className="text-left sm:text-right">
                  {vocabLoading && !vocabProfile ? (
                    <div className="text-[13px] text-[#86868b]">分析词库中…</div>
                  ) : vocabProfile &&
                    vocabProfile.estimatedVocab.directKnown >= 250 &&
                    profileInput.totalWordsRead >= 1500 ? (
                    <>
                      <div className="flex items-baseline sm:justify-end gap-1.5">
                        <span className="text-[11.5px] text-[#86868b]">估算词汇量</span>
                        <span className="text-[24px] font-semibold tracking-tight text-[#1d1d1f] tabular-nums">
                          {vocabProfile.estimatedVocab.point.toLocaleString()}
                        </span>
                        <span className="text-[12px] text-[#6e6e73]">词</span>
                      </div>
                      <div className="text-[11px] text-[#86868b] tabular-nums">
                        参考区间 {vocabProfile.estimatedVocab.min.toLocaleString()} –{" "}
                        {vocabProfile.estimatedVocab.max.toLocaleString()} · 已识别{" "}
                        {vocabProfile.estimatedVocab.directKnown.toLocaleString()} 词元
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-baseline sm:justify-end gap-1.5">
                        <span className="text-[11.5px] text-[#86868b]">已识别词元</span>
                        <span className="text-[24px] font-semibold tracking-tight text-[#1d1d1f] tabular-nums">
                          {(vocabProfile?.estimatedVocab.directKnown || 0).toLocaleString()}
                        </span>
                        <span className="text-[12px] text-[#6e6e73]">词</span>
                      </div>
                      <div className="text-[11px] text-[#86868b]">
                        继续精读后自动解锁完整词汇量评估
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Exam Band Progress Bars */}
              <div className="mt-4 space-y-3">
                {(vocabProfile?.bands || []).map((band) => {
                  const style = BAND_COLORS[band.id] || BAND_COLORS.oxford3000;
                  return (
                    <button
                      key={band.id}
                      type="button"
                      onClick={() =>
                        onOpenExamBand
                          ? onOpenExamBand({
                              id: band.id,
                              label: band.label,
                              shortLabel: band.shortLabel,
                              words: band.vocabWords || [],
                            })
                          : onNavigateTab("words")
                      }
                      className="w-full text-left group rounded-xl px-2.5 py-2 -mx-2.5 hover:bg-[#F5F5F7]/90 transition-colors"
                      title={`点击在生词本中筛选「${band.shortLabel}」词卡（已掌握/识别 ${band.mastered} 词，攻克中 ${band.learning} 词）`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[12.5px] mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0"
                            style={{
                              backgroundColor: style.badgeBg,
                              color: style.badgeText,
                            }}
                          >
                            {band.shortLabel}
                          </span>
                          <span className="text-[#3a3a3e] font-medium truncate group-hover:text-[#0071E3] transition-colors">
                            {band.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-[12px] tabular-nums">
                          <span className="text-[#86868b] hidden sm:inline">
                            {band.mastered.toLocaleString()}
                            {band.learning > 0 ? ` (+${band.learning})` : ""} /{" "}
                            {band.total.toLocaleString()}
                          </span>
                          <span className="font-semibold text-[#1d1d1f] w-11 text-right">
                            {band.masteredPercent}%
                          </span>
                        </div>
                      </div>

                      {/* Dual-layer progress bar */}
                      <div className="relative h-2 rounded-full bg-black/[0.055] overflow-hidden">
                        {/* Outer bar: mastered + learning */}
                        {band.coveragePercent > 0 && (
                          <div
                            className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(1.5, band.coveragePercent)}%`,
                              backgroundColor: style.learning,
                            }}
                          />
                        )}
                        {/* Inner bar: mastered / recognized */}
                        {band.masteredPercent > 0 && (
                          <div
                            className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(1.2, band.masteredPercent)}%`,
                              backgroundColor: style.bar,
                            }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}

                {!vocabLoading && (!vocabProfile || vocabProfile.bands.length === 0) && (
                  <div className="py-10 text-center text-[13px] text-[#86868b]">
                    暂时无法加载词典评估数据
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#86868b]">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0071E3]" />
                  已掌握 / 精读无障碍识别
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0071E3]/25" />
                  生词本攻克中
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("review")}
                className="text-[#0071E3] font-medium hover:underline inline-flex items-center gap-0.5"
              >
                {stats.dueReviewCount > 0
                  ? `去复习 ${stats.dueReviewCount} 个到期生词`
                  : "进入间隔复习"}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Daily Quests + Continue Reading */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 4 cols: Daily Quests */}
          <div className="lg:col-span-4 apple-surface p-5 sm:p-6 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em] flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  今日任务
                </h2>
                <p className="text-[12px] text-[#86868b] mt-0.5">
                  完成日常精读闭环，稳定积累经验
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[#F5F5F7] text-[11.5px] font-semibold text-[#1d1d1f] tabular-nums">
                {completedQuests} / {stats.quests.length}
              </span>
            </div>

            <div className="space-y-2.5 flex-1">
              {stats.quests.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    if (q.actionTab === "read" && primaryRecent) {
                      onOpenDoc(primaryRecent.doc.id);
                    } else {
                      onNavigateTab(q.actionTab);
                    }
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                    q.done
                      ? "bg-[#34C759]/[0.06] border-[#34C759]/20"
                      : "bg-[#F9F9FB] border-black/[0.05] hover:border-[#0071E3]/35 hover:bg-white"
                  }`}
                >
                  <span className="mt-0.5 shrink-0">
                    {q.done ? (
                      <CheckCircle2 className="w-4 h-4 text-[#34C759]" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#c7c7cc]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[13px] font-medium leading-snug ${
                          q.done ? "text-[#3a3a3e] line-through opacity-75" : "text-[#1d1d1f]"
                        }`}
                      >
                        {q.title}
                      </span>
                      <span className="text-[10.5px] font-semibold text-[#0071E3] bg-[#0071E3]/10 px-1.5 py-0.5 rounded-md shrink-0 tabular-nums">
                        +{q.xpReward} XP
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#86868b] mt-1 line-clamp-1">
                      {q.subtitle}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className={q.done ? "text-[#1f8e3d] font-medium" : "text-[#6e6e73]"}>
                        {q.progressText}
                      </span>
                      {!q.done && (
                        <span className="text-[#0071E3] font-medium inline-flex items-center gap-0.5">
                          {q.actionLabel}
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right 8 cols: Continue Reading / Active Main Quests */}
          <div className="lg:col-span-8 apple-surface p-5 sm:p-6 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em] flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#0071E3]" />
                  最近在读
                </h2>
                <p className="text-[12px] text-[#86868b] mt-0.5">
                  从上次停下的地方直接切入精读
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("library")}
                className="text-[12.5px] text-[#0071E3] font-medium hover:underline inline-flex items-center gap-0.5"
              >
                全部文库（{stats.totalDocs}）
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {stats.recentDocs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                {stats.recentDocs.map((item) => (
                  <article
                    key={item.doc.id}
                    onClick={() => onOpenDoc(item.doc.id)}
                    className="group rounded-2xl bg-[#F9F9FB] hover:bg-white border border-black/[0.06] hover:border-[#0071E3]/35 hover:shadow-[0_6px_22px_rgba(0,0,0,0.05)] p-4 flex flex-col justify-between gap-3 cursor-pointer transition-all"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5 text-[11px] text-[#86868b] mb-2">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-black/[0.05] text-[#3a3a3e] font-medium truncate">
                          {item.category}
                        </span>
                        <span className="shrink-0">
                          {formatRelativeTime(item.lastReadAt)}
                        </span>
                      </div>

                      <h3 className="font-serif-reading text-[15.5px] font-semibold text-[#1d1d1f] leading-snug line-clamp-2 group-hover:text-[#0071E3] transition-colors">
                        {item.doc.title}
                      </h3>
                      {item.doc.author && (
                        <p className="text-[11.5px] text-[#86868b] mt-1 truncate">
                          {item.doc.author}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-black/[0.05]">
                      <div className="flex items-center justify-between text-[11.5px] text-[#6e6e73] tabular-nums">
                        <span>
                          {item.progressPercent >= 98
                            ? "已读完"
                            : item.progressPercent > 0
                            ? `已读 ${item.progressPercent}%`
                            : "尚未开始"}
                        </span>
                        <span>{formatCompactCount(item.wordCount)} 词</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/[0.06] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            item.progressPercent >= 98 ? "bg-[#34C759]" : "bg-[#0071E3]"
                          }`}
                          style={{ width: `${Math.max(4, item.progressPercent)}%` }}
                        />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="flex-1 rounded-2xl border border-dashed border-black/12 bg-[#F9F9FB] p-8 flex flex-col items-center justify-center text-center gap-3">
                <BookOpen className="w-7 h-7 text-[#c7c7cc]" />
                <div>
                  <p className="text-[14px] font-medium text-[#1d1d1f]">你的精读文库还是空的</p>
                  <p className="text-[12.5px] text-[#86868b] mt-1">
                    导入一篇网页长文、PDF 书籍或粘贴英文段落，立刻开始积累经验与词汇量
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onQuickImport}
                  className="apple-btn-primary mt-1"
                >
                  <Plus className="w-4 h-4" />
                  导入第一篇文章
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 3.5 Daily Resurface: Readwise-style Knowledge Echo */}
        {resurfaceItems.length > 0 && (
          <section className="apple-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#AF52DE]" />
                  温故知新 · 今日知识回响
                </h2>
                <p className="text-[12px] text-[#86868b] mt-0.5">
                  从你的历史划线与概念卡片中智能重现，让旧知识持续复利
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResurfaceSeed((s) => s + 1)}
                className="apple-btn !py-1.5 !px-3 !text-[12px]"
                title="换一批今日重现内容"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                换一批
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {resurfaceItems.map((item) => {
                if (item.kind === "sentence") {
                  const hl = item.highlight;
                  const noteText =
                    hl.userNote?.trim() ||
                    hl.explainNote?.trim() ||
                    hl.translation?.trim() ||
                    hl.grammarNote?.trim() ||
                    "";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (onJumpToSource) {
                          onJumpToSource(
                            hl.documentId,
                            hl.paragraphIndex,
                            hl.id,
                            hl.selectedText
                          );
                        } else {
                          onOpenDoc(hl.documentId);
                        }
                      }}
                      className="text-left rounded-2xl border border-black/[0.06] bg-[#FAFAFC] hover:bg-white hover:border-[#0071E3]/35 hover:shadow-[0_4px_14px_rgba(0,0,0,0.04)] p-4 transition-all flex flex-col justify-between gap-3 group"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3]">
                            <Quote className="w-3 h-3" />
                            金句回响
                          </span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-[#86868b] group-hover:text-[#0071E3] transition-colors shrink-0" />
                        </div>
                        <p className="text-[13.5px] leading-[1.6] text-[#1d1d1f] font-serif line-clamp-3">
                          “{hl.selectedText}”
                        </p>
                        {noteText && (
                          <p className="text-[12px] leading-[1.5] text-[#6e6e73] line-clamp-2">
                            {noteText}
                          </p>
                        )}
                      </div>
                      <div className="text-[11px] text-[#86868b] truncate pt-2 border-t border-black/[0.05]">
                        出自《{item.docTitle}》
                      </div>
                    </button>
                  );
                }
                const concept = item.concept;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onOpenConcept ? onOpenConcept(concept.title) : onNavigateTab("concepts")
                    }
                    className="text-left rounded-2xl border border-black/[0.06] bg-[#FAFAFC] hover:bg-white hover:border-[#AF52DE]/35 hover:shadow-[0_4px_14px_rgba(0,0,0,0.04)] p-4 transition-all flex flex-col justify-between gap-3 group"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#AF52DE]/10 text-[#AF52DE]">
                          <Lightbulb className="w-3 h-3" />
                          概念卡片
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#86868b] group-hover:text-[#AF52DE] transition-colors shrink-0" />
                      </div>
                      <div className="text-[14px] font-semibold text-[#1d1d1f] line-clamp-1">
                        {concept.title}
                        {concept.englishTerm ? (
                          <span className="ml-1.5 text-[12px] font-normal text-[#6e6e73]">
                            {concept.englishTerm}
                          </span>
                        ) : null}
                      </div>
                      {concept.summary && (
                        <p className="text-[12.5px] leading-[1.55] text-[#6e6e73] line-clamp-3">
                          {concept.summary}
                        </p>
                      )}
                    </div>
                    <div className="text-[11px] text-[#86868b] truncate pt-2 border-t border-black/[0.05]">
                      {item.docTitle ? `关联《${item.docTitle}》` : "前往笔记与概念库"}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 4. Bottom Row: 12-Week Activity Heatmap + Domain Skill Tree */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 cols: Activity Heatmap */}
          <div className="lg:col-span-7 apple-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em]">
                  近 12 周精读轨迹
                </h2>
                <p className="text-[12px] text-[#86868b] mt-0.5">
                  共活跃{" "}
                  <strong className="font-semibold text-[#1d1d1f] tabular-nums">
                    {stats.activeDaysLast84}
                  </strong>{" "}
                  天 · 最长连胜{" "}
                  <strong className="font-semibold text-[#1d1d1f] tabular-nums">
                    {stats.longestStreak}
                  </strong>{" "}
                  天
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#86868b]">
                <span>少</span>
                {([0, 1, 2, 3, 4] as const).map((lvl) => (
                  <span
                    key={lvl}
                    className={`w-3 h-3 rounded-[3px] ${heatColor(lvl)}`}
                  />
                ))}
                <span>多</span>
              </div>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="grid grid-cols-12 gap-1.5 min-w-[340px]">
                {heatmapWeeks.map((week, wi) => (
                  <div key={wi} className="grid grid-rows-7 gap-1.5">
                    {week.map((day) => (
                      <div
                        key={day.date}
                        title={`${day.date} · ${
                          day.count > 0 ? `${day.count} 点精读活跃度` : "无记录"
                        }`}
                        className={`aspect-square rounded-[4px] transition-transform hover:scale-110 ${heatColor(
                          day.level
                        )}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right 5 cols: Domain Skill Tree */}
          <div className="lg:col-span-5 apple-surface p-5 sm:p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-[15.5px] font-semibold text-[#1d1d1f] tracking-[-0.01em]">
                    知识领域专精
                  </h2>
                  <p className="text-[12px] text-[#86868b] mt-0.5">
                    基于文库行业分类自动点亮的阅读技能树
                  </p>
                </div>
              </div>

              {stats.domainSkills.length > 0 ? (
                <div className="space-y-2">
                  {stats.domainSkills.map((d) => (
                    <button
                      key={d.category}
                      type="button"
                      onClick={() =>
                        onOpenCategory
                          ? onOpenCategory(d.category)
                          : onNavigateTab("library")
                      }
                      className="w-full text-left group rounded-xl px-2.5 py-1.5 -mx-2.5 hover:bg-[#F5F5F7]/90 transition-colors space-y-1"
                      title={`点击在文库中筛选「${d.category}」分类`}
                    >
                      <div className="flex items-center justify-between text-[12.5px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-[#1d1d1f] truncate group-hover:text-[#0071E3] transition-colors">
                            {d.category}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[10.5px] font-semibold text-[#0071E3] tabular-nums">
                            Lv.{d.skillLevel}
                          </span>
                        </div>
                        <span className="text-[11.5px] text-[#86868b] tabular-nums shrink-0">
                          {d.docCount} 篇 · {d.sharePercent}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/[0.055] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#0071E3] to-[#5E5CE6]"
                          style={{ width: `${Math.max(6, d.sharePercent)}%` }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-[12.5px] text-[#86868b]">
                  导入文章后将自动按领域点亮技能树
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-black/[0.06] flex items-center justify-between text-[11.5px] text-[#86868b]">
              <span>
                已沉淀 {stats.sentenceHighlights} 句划线 · {stats.conceptsCount} 个概念
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab("history")}
                className="text-[#0071E3] font-medium hover:underline"
              >
                查看详细记录
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
