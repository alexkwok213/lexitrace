import { getDocCategory, getDocContentType } from "./doc-meta";
import { isDueForReview } from "./srs";
import type { DocumentItem, KnowledgeState } from "./types";

export interface RadarAttribute {
  key: "read" | "vocab" | "memory" | "insight" | "focus" | "breadth";
  label: string;
  score: number; // 0 - 100
  rawLabel: string;
}

export interface DailyQuest {
  id: string;
  title: string;
  subtitle: string;
  done: boolean;
  progressText: string;
  xpReward: number;
  actionTab: "review" | "read" | "library";
  actionLabel: string;
}

export interface RecentDocSummary {
  doc: DocumentItem;
  isBook: boolean;
  category: string;
  progressPercent: number;
  lastReadAt: string;
  wordCount: number;
  readingSeconds: number;
}

export interface HeatmapDay {
  date: string; // YYYY-MM-DD
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface DomainSkill {
  category: string;
  docCount: number;
  wordsRead: number;
  sharePercent: number;
  skillLevel: number;
}

export interface ReaderStats {
  xp: number;
  level: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpNeededForLevel: number;
  levelProgressPercent: number;
  title: string;
  currentStreak: number;
  longestStreak: number;
  activeDaysLast84: number;
  totalDocs: number;
  bookCount: number;
  articleCount: number;
  noteCount: number;
  finishedCount: number;
  totalWordsRead: number;
  totalReadingSeconds: number;
  masteredVocab: number;
  learningVocab: number;
  totalVocab: number;
  dueReviewCount: number;
  sentenceHighlights: number;
  annotatedHighlights: number;
  conceptsCount: number;
  notesCount: number;
  radar: RadarAttribute[];
  quests: DailyQuest[];
  recentDocs: RecentDocSummary[];
  heatmap: HeatmapDay[];
  domainSkills: DomainSkill[];
}

export interface ExamBandStat {
  id: "oxford3000" | "cet4" | "cet6" | "ky" | "ielts" | "toefl" | "gre";
  label: string;
  shortLabel: string;
  total: number;
  mastered: number;
  learning: number;
  explicitMastered: number;
  masteredPercent: number;
  coveragePercent: number;
  vocabWords?: string[];
}

export interface VocabProfileResponse {
  available: boolean;
  estimatedVocab: {
    point: number;
    min: number;
    max: number;
    directKnown: number;
    confidence: "low" | "medium" | "high";
    basisNote: string;
  };
  bands: ExamBandStat[];
}

function toLocalDateKey(isoOrDate: string | Date): string | null {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function countEnglishWordsInParagraphs(paragraphs: string[]): number {
  let total = 0;
  for (const p of paragraphs) {
    if (!p || p.startsWith("[图片]")) continue;
    const matches = p.match(/[A-Za-z][A-Za-z'-]*/g);
    if (matches) total += matches.length;
  }
  return total;
}

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

/** Smooth saturating curve: reaches ~50 at `halfAt`, approaches 100 asymptotically */
function saturate(value: number, halfAt: number): number {
  if (value <= 0) return 0;
  return clampScore((value / (value + halfAt)) * 100);
}

export function formatReadingDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} 秒`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours} 小时 ${rem} 分` : `${hours} 小时`;
}

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const days = Math.floor(diffSec / 86400);
  if (days === 1) return "昨天";
  if (days < 30) return `${days} 天前`;
  return `${Math.floor(days / 30)} 个月前`;
}

export function formatCompactCount(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, "")} 万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return 120 * (level - 1) * (level - 1);
}

function buildDynamicTitle(level: number, topCategory: string | null): string {
  const domain = topCategory && topCategory !== "其他" ? topCategory : null;
  if (level <= 1) return "见习精读者";
  if (level <= 3) return "原文探索者";
  if (level <= 6) return domain ? `${domain}研读者` : "双语精读行者";
  if (level <= 10) return domain ? `${domain}文献猎人` : "高阶原著猎手";
  if (level <= 15) return domain ? `${domain}原著学者` : "深度精读学者";
  return domain ? `${domain}博雅大师` : "博雅通识大师";
}

export function computeReaderStats(state: KnowledgeState): ReaderStats {
  const now = new Date();
  const todayKey = toLocalDateKey(now) || "";

  let bookCount = 0;
  let articleCount = 0;
  let noteCount = 0;
  let finishedCount = 0;
  let totalWordsRead = 0;
  let totalReadingSeconds = 0;
  let todayReadDocs = 0;

  const domainMap = new Map<string, { docCount: number; wordsRead: number }>();
  const tagSet = new Set<string>();
  const activityByDate = new Map<string, number>();

  const bumpActivity = (iso?: string, weight = 1) => {
    if (!iso) return;
    const key = toLocalDateKey(iso);
    if (!key) return;
    activityByDate.set(key, (activityByDate.get(key) || 0) + weight);
  };

  const docWordCounts = new Map<string, number>();

  for (const doc of state.documents) {
    const ct = getDocContentType(doc);
    if (doc.kind === "ai_note") noteCount++;
    else if (ct === "book") bookCount++;
    else articleCount++;

    const prog = state.readingProgress[doc.id];
    const wc = doc.bodyDeferred ? doc.meta?.wordCount ?? 0 : countEnglishWordsInParagraphs(doc.paragraphs);
    docWordCounts.set(doc.id, wc);

    const pct =
      doc.status === "done"
        ? 100
        : Math.max(0, Math.min(100, prog?.progressPercent || 0));
    if (pct >= 98 || doc.status === "done") finishedCount++;

    const readWords = Math.round((wc * pct) / 100);
    totalWordsRead += readWords;
    if (prog?.totalReadingSeconds) {
      totalReadingSeconds += prog.totalReadingSeconds;
    }

    if (prog?.lastReadAt) {
      bumpActivity(prog.lastReadAt, 3);
      if (toLocalDateKey(prog.lastReadAt) === todayKey) {
        todayReadDocs++;
      }
    }

    const cat = getDocCategory(doc);
    const curDomain = domainMap.get(cat) || { docCount: 0, wordsRead: 0 };
    curDomain.docCount += 1;
    curDomain.wordsRead += Math.max(readWords, wc > 0 ? Math.min(wc, 150) : 0);
    domainMap.set(cat, curDomain);

    for (const t of doc.tags || []) {
      if (t.trim()) tagSet.add(t.trim().toLowerCase());
    }
  }

  let masteredVocab = 0;
  let learningVocab = 0;
  let dueReviewCount = 0;
  let totalReviews = 0;
  let srsStageSum = 0;

  for (const card of state.vocabCards) {
    if (card.status === "mastered" || card.srsStage >= 5) masteredVocab++;
    else learningVocab++;
    if (isDueForReview(card.nextReviewAt)) dueReviewCount++;
    totalReviews += card.reviewCount || 0;
    srsStageSum += card.srsStage || 0;
    bumpActivity(card.createdAt, 1);
  }

  let sentenceHighlights = 0;
  let annotatedHighlights = 0;
  let todayDepthActions = 0;

  for (const h of state.highlights) {
    if (h.type === "sentence") sentenceHighlights++;
    if (h.userNote && h.userNote.trim()) annotatedHighlights++;
    bumpActivity(h.createdAt, 2);
    if (toLocalDateKey(h.createdAt) === todayKey) {
      todayDepthActions++;
    }
  }

  let todayLookups = 0;
  for (const l of state.lookupHistory) {
    bumpActivity(l.createdAt, 1);
    if (toLocalDateKey(l.createdAt) === todayKey) {
      todayLookups++;
    }
  }

  for (const c of state.concepts) {
    bumpActivity(c.createdAt, 3);
    if (toLocalDateKey(c.createdAt) === todayKey) todayDepthActions++;
  }
  for (const n of state.cornellNotes) {
    bumpActivity(n.updatedAt, 3);
    if (toLocalDateKey(n.updatedAt) === todayKey) todayDepthActions++;
  }

  // Experience & RPG Level
  const xp = Math.max(
    0,
    Math.round(totalWordsRead / 100) +
      masteredVocab * 15 +
      learningVocab * 4 +
      totalReviews * 5 +
      sentenceHighlights * 8 +
      annotatedHighlights * 12 +
      state.concepts.length * 20 +
      state.cornellNotes.length * 25 +
      finishedCount * 40 +
      state.documents.length * 10
  );

  const level = Math.floor(Math.sqrt(xp / 120)) + 1;
  const currentLevelFloorXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const xpIntoLevel = Math.max(0, xp - currentLevelFloorXp);
  const xpNeededForLevel = Math.max(1, nextLevelXp - currentLevelFloorXp);
  const levelProgressPercent = Math.min(
    100,
    Math.round((xpIntoLevel / xpNeededForLevel) * 100)
  );

  // Streaks & 84-day (12-week) heatmap
  const heatmap: HeatmapDay[] = [];
  let activeDaysLast84 = 0;
  const countsForScale: number[] = [];

  for (let i = 83; i >= 0; i--) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = toLocalDateKey(d)!;
    const count = activityByDate.get(key) || 0;
    if (count > 0) {
      activeDaysLast84++;
      countsForScale.push(count);
    }
    heatmap.push({ date: key, count, level: 0 });
  }

  const maxDayCount = Math.max(1, ...countsForScale);
  for (const cell of heatmap) {
    if (cell.count === 0) cell.level = 0;
    else {
      const ratio = cell.count / maxDayCount;
      if (ratio <= 0.25) cell.level = 1;
      else if (ratio <= 0.5) cell.level = 2;
      else if (ratio <= 0.78) cell.level = 3;
      else cell.level = 4;
    }
  }

  // Current streak (counting back from today; if today has 0 activity, check yesterday so streak doesn't vanish at 00:01)
  let currentStreak = 0;
  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  if ((activityByDate.get(toLocalDateKey(cursor)!) || 0) === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while ((activityByDate.get(toLocalDateKey(cursor)!) || 0) > 0) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
    if (currentStreak > 3650) break;
  }

  // Longest streak across all recorded dates
  const sortedDates = Array.from(activityByDate.keys()).sort();
  let longestStreak = currentStreak;
  let run = 0;
  let prevMs: number | null = null;
  for (const key of sortedDates) {
    const ms = new Date(`${key}T00:00:00`).getTime();
    if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevMs = ms;
  }

  // Domain skill tree
  const totalDomainWeight = Array.from(domainMap.values()).reduce(
    (acc, v) => acc + Math.max(1, v.wordsRead),
    0
  );
  const domainSkills: DomainSkill[] = Array.from(domainMap.entries())
    .map(([category, info]) => {
      const sharePercent =
        totalDomainWeight > 0
          ? Math.round((Math.max(1, info.wordsRead) / totalDomainWeight) * 100)
          : 0;
      const skillLevel = Math.max(
        1,
        Math.min(10, Math.floor(Math.sqrt(info.wordsRead / 500 + info.docCount * 1.5)) + 1)
      );
      return {
        category,
        docCount: info.docCount,
        wordsRead: info.wordsRead,
        sharePercent,
        skillLevel,
      };
    })
    .sort((a, b) => b.wordsRead - a.wordsRead || b.docCount - a.docCount)
    .slice(0, 6);

  const topCategory = domainSkills[0]?.category || null;
  const title = buildDynamicTitle(level, topCategory);

  // Six-dimensional RPG attributes (0 - 100)
  const avgSrs =
    state.vocabCards.length > 0 ? srsStageSum / state.vocabCards.length : 0;
  const memoryScore = clampScore(
    saturate(totalReviews, 25) * 0.55 +
      Math.min(100, (avgSrs / 4) * 100) * 0.45
  );
  const insightRaw =
    sentenceHighlights +
    annotatedHighlights * 2 +
    state.concepts.length * 3 +
    state.cornellNotes.length * 3;

  const radar: RadarAttribute[] = [
    {
      key: "read",
      label: "阅读量",
      score: saturate(totalWordsRead, 12000),
      rawLabel: `${formatCompactCount(totalWordsRead)} 词`,
    },
    {
      key: "vocab",
      label: "词汇力",
      score: saturate(masteredVocab * 2.5 + learningVocab, 80),
      rawLabel: `${masteredVocab}/${state.vocabCards.length} 词`,
    },
    {
      key: "memory",
      label: "记忆力",
      score: memoryScore,
      rawLabel: `${totalReviews} 次复习`,
    },
    {
      key: "insight",
      label: "洞察力",
      score: saturate(insightRaw, 24),
      rawLabel: `${sentenceHighlights + state.concepts.length} 条沉淀`,
    },
    {
      key: "focus",
      label: "专注力",
      score: saturate(totalReadingSeconds / 60 + currentStreak * 15, 180),
      rawLabel: formatReadingDuration(totalReadingSeconds),
    },
    {
      key: "breadth",
      label: "广度",
      score: saturate(domainMap.size * 4 + tagSet.size, 18),
      rawLabel: `${domainMap.size} 个领域`,
    },
  ];

  // Recent reading (up to 3)
  const recentDocs: RecentDocSummary[] = state.documents
    .map((doc) => {
      const prog = state.readingProgress[doc.id];
      const pct =
        doc.status === "done"
          ? 100
          : Math.max(0, Math.min(100, prog?.progressPercent || 0));
      return {
        doc,
        isBook: getDocContentType(doc) === "book",
        category: getDocCategory(doc),
        progressPercent: pct,
        lastReadAt: prog?.lastReadAt || doc.updatedAt || doc.createdAt,
        hasProgress: Boolean(prog?.lastReadAt),
        wordCount: docWordCounts.get(doc.id) || 0,
        readingSeconds: prog?.totalReadingSeconds || 0,
      };
    })
    .sort((a, b) => {
      if (a.hasProgress !== b.hasProgress) return a.hasProgress ? -1 : 1;
      return b.lastReadAt.localeCompare(a.lastReadAt);
    })
    .slice(0, 3)
    .map(({ hasProgress: _unused, ...rest }) => rest);

  // Daily Quests
  const reviewDone = state.vocabCards.length > 0 && dueReviewCount === 0;
  const readingDone = todayReadDocs > 0;
  const depthDone = todayDepthActions >= 1 || todayLookups >= 3;

  const quests: DailyQuest[] = [
    {
      id: "quest-review",
      title: dueReviewCount > 0 ? `清空 ${dueReviewCount} 个待复习生词` : "今日生词复习已清空",
      subtitle:
        state.vocabCards.length === 0
          ? "阅读中点击生词加入生词本即可开启间隔复习"
          : dueReviewCount > 0
          ? "按艾宾浩斯曲线巩固记忆，稳步提升记忆力属性"
          : "太棒了，今天到期的单词已全部复习完成",
      done: reviewDone,
      progressText:
        state.vocabCards.length === 0
          ? "待解锁"
          : dueReviewCount > 0
          ? `剩余 ${dueReviewCount}`
          : "已完成",
      xpReward: 25,
      actionTab: state.vocabCards.length === 0 ? "read" : "review",
      actionLabel: state.vocabCards.length === 0 ? "去精读" : "去复习",
    },
    {
      id: "quest-read",
      title: "完成今日精读打卡",
      subtitle:
        recentDocs[0]
          ? `继续阅读《${recentDocs[0].doc.title.slice(0, 18)}${recentDocs[0].doc.title.length > 18 ? "…" : ""}》`
          : "导入第一篇英文文章并开始阅读",
      done: readingDone,
      progressText: readingDone ? `已读 ${todayReadDocs} 篇` : "0 / 1 篇",
      xpReward: 20,
      actionTab: recentDocs[0] ? "read" : "library",
      actionLabel: recentDocs[0] ? "继续读" : "去导入",
    },
    {
      id: "quest-depth",
      title: "留下 1 条划线 / 批注或查词 3 次",
      subtitle: "把读到的好句子、生词或思考沉淀到个人知识库",
      done: depthDone,
      progressText: depthDone
        ? "已达成"
        : `${Math.min(3, todayLookups)}/3 查词 · ${todayDepthActions}/1 沉淀`,
      xpReward: 15,
      actionTab: recentDocs[0] ? "read" : "library",
      actionLabel: "去记录",
    },
  ];

  return {
    xp,
    level,
    currentLevelFloorXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeededForLevel,
    levelProgressPercent,
    title,
    currentStreak,
    longestStreak,
    activeDaysLast84,
    totalDocs: state.documents.length,
    bookCount,
    articleCount,
    noteCount,
    finishedCount,
    totalWordsRead,
    totalReadingSeconds,
    masteredVocab,
    learningVocab,
    totalVocab: state.vocabCards.length,
    dueReviewCount,
    sentenceHighlights,
    annotatedHighlights,
    conceptsCount: state.concepts.length,
    notesCount: state.cornellNotes.length,
    radar,
    quests,
    recentDocs,
    heatmap,
    domainSkills,
  };
}

/**
 * Extract unique English words encountered in actually-read portions of documents
 * (excluding words the user is currently struggling with / learning) for ECDICT vocab-profile estimation.
 */
export function extractVocabProfileInput(state: KnowledgeState): {
  masteredWords: string[];
  learningWords: string[];
  encounteredWords: string[];
  totalWordsRead: number;
} {
  const masteredSet = new Set<string>();
  const learningSet = new Set<string>();

  for (const c of state.vocabCards) {
    const key = (c.lemma || c.word || "").trim().toLowerCase();
    if (!key || !/^[a-z][a-z'-]*$/.test(key)) continue;
    if (c.status === "mastered" || c.srsStage >= 5) masteredSet.add(key);
    else learningSet.add(key);
  }

  const recentLookupSet = new Set<string>();
  for (const l of state.lookupHistory.slice(0, 600)) {
    const key = (l.lemma || l.selectedText || "").trim().toLowerCase();
    if (key && /^[a-z][a-z'-]*$/.test(key) && !masteredSet.has(key)) {
      recentLookupSet.add(key);
    }
  }

  const encounteredSet = new Set<string>();
  let totalWordsRead = 0;
  const MAX_ENCOUNTERED = 12000;
  const deferredReadDocIds = new Set<string>();

  const harvestText = (text: string) => {
    if (encounteredSet.size >= MAX_ENCOUNTERED) return;
    const matches = text.match(/[A-Za-z]{3,}/g);
    if (!matches) return;
    for (const raw of matches) {
      const low = raw.toLowerCase();
      if (!learningSet.has(low) && !recentLookupSet.has(low)) {
        encounteredSet.add(low);
        if (encounteredSet.size >= MAX_ENCOUNTERED) break;
      }
    }
  };

  for (const doc of state.documents) {
    const prog = state.readingProgress[doc.id];
    const totalParas = doc.paragraphs.length;

    // Cloud books with bodyDeferred=true still carry meta.wordCount and readingProgress:
    // count their read words so vocabulary size estimation never zeroes out read books.
    if (totalParas === 0) {
      if (doc.bodyDeferred && doc.meta?.wordCount) {
        const pct =
          doc.status === "done"
            ? 100
            : Math.max(0, Math.min(100, prog?.progressPercent || 0));
        if (pct > 0) {
          totalWordsRead += Math.round((doc.meta.wordCount * pct) / 100);
          deferredReadDocIds.add(doc.id);
        }
      }
      continue;
    }

    let endPara = 0;
    if (doc.status === "done" || (prog && prog.progressPercent >= 98)) {
      endPara = totalParas;
    } else if (prog && (prog.maxParagraphIndex > 0 || prog.progressPercent > 0)) {
      endPara = Math.max(
        prog.maxParagraphIndex + 1,
        Math.ceil((totalParas * prog.progressPercent) / 100)
      );
    } else if (prog && prog.openCount > 0 && prog.totalReadingSeconds >= 15) {
      endPara = Math.min(totalParas, 2);
    } else {
      continue;
    }

    endPara = Math.min(totalParas, endPara);
    for (let i = 0; i < endPara; i++) {
      const p = doc.paragraphs[i];
      if (!p || p.startsWith("[图片]")) continue;
      const matches = p.match(/[A-Za-z]{3,}/g);
      if (!matches) continue;
      totalWordsRead += matches.length;
      harvestText(p);
    }
  }

  // Harvest encountered words from saved context sentences inside deferred cloud books
  if (deferredReadDocIds.size > 0 && encounteredSet.size < MAX_ENCOUNTERED) {
    for (const h of state.highlights) {
      if (deferredReadDocIds.has(h.documentId) && h.contextSentence) {
        harvestText(h.contextSentence);
      }
    }
    for (const l of state.lookupHistory) {
      if (deferredReadDocIds.has(l.documentId) && l.contextSentence) {
        harvestText(l.contextSentence);
      }
    }
  }

  return {
    masteredWords: Array.from(masteredSet),
    learningWords: Array.from(learningSet),
    encounteredWords: Array.from(encounteredSet),
    totalWordsRead,
  };
}

export interface ReadingMetrics {
  wordCount: number;
  estimatedMinutes: number;
  avgSentenceWords: number;
  difficultyLabel: "轻松" | "标准" | "进阶" | "学术";
}

/**
 * Computes intensive English reading time (~160 wpm) and sentence-complexity
 * difficulty tier from loaded paragraphs (falling back to wordCountHint for deferred books).
 */
export function estimateReadingMetrics(
  paragraphs: string[],
  wordCountHint?: number
): ReadingMetrics {
  let words = 0;
  let sentences = 0;
  let longWords = 0;

  for (let i = 0; i < paragraphs.length && i < 200; i++) {
    const p = paragraphs[i];
    if (!p || p.startsWith("[图片]") || p.startsWith("[代码块]")) continue;
    const tokens = p.match(/[A-Za-z][A-Za-z'-]*/g);
    if (!tokens || tokens.length === 0) continue;
    words += tokens.length;
    for (const t of tokens) {
      if (t.length >= 8) longWords += 1;
    }
    const punct = p.match(/[.!?]+(?:\s|$|["'”’)])/g);
    sentences += Math.max(1, punct ? punct.length : 1);
  }

  const effectiveWords =
    paragraphs.length > 200 && wordCountHint && wordCountHint > words
      ? wordCountHint
      : words || wordCountHint || 0;
  const estimatedMinutes = Math.max(1, Math.round(effectiveWords / 160));
  const avgSentenceWords = sentences > 0 ? Math.round(words / sentences) : 0;
  const longRatio = words > 0 ? longWords / words : 0;

  let difficultyLabel: ReadingMetrics["difficultyLabel"] = "标准";
  if (words === 0) {
    difficultyLabel = "标准";
  } else if (avgSentenceWords >= 24 || longRatio >= 0.2) {
    difficultyLabel = "学术";
  } else if (avgSentenceWords >= 18 || longRatio >= 0.14) {
    difficultyLabel = "进阶";
  } else if (avgSentenceWords <= 12 && longRatio < 0.1) {
    difficultyLabel = "轻松";
  }

  return {
    wordCount: effectiveWords,
    estimatedMinutes,
    avgSentenceWords,
    difficultyLabel,
  };
}

export interface ArticleReadabilityReport {
  wordCount: number;
  uniqueWordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  longSentenceCount: number;
  knownCoveragePct: number;
  zone: "comfort" | "sweet-spot" | "challenge";
  zoneLabel: string;
}

/**
 * Zero-AI local readability & Krashen i+1 vocabulary coverage estimator for Guide mode.
 */
export function computeArticleReadability(
  paragraphs: string[],
  advancedWordCount = 0
): ArticleReadabilityReport {
  let wordCount = 0;
  let sentenceCount = 0;
  let longSentenceCount = 0;
  const uniqueWords = new Set<string>();

  for (const raw of paragraphs) {
    if (!raw) continue;
    const p = raw.trim();
    if (!p || p.startsWith("[图片]") || p.startsWith("[代码块]") || /^#{1,3}\s+/.test(p)) {
      continue;
    }
    const tokens = p.match(/[A-Za-z][A-Za-z'-]*/g);
    if (!tokens || tokens.length === 0) continue;
    wordCount += tokens.length;
    for (const t of tokens) {
      const low = t.toLowerCase();
      if (low.length >= 2) uniqueWords.add(low);
    }
    const sentences = p
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => /[A-Za-z]/.test(s));
    const count = Math.max(1, sentences.length);
    sentenceCount += count;
    for (const s of sentences) {
      const sWords = s.match(/[A-Za-z][A-Za-z'-]*/g)?.length || 0;
      if (sWords >= 26) longSentenceCount += 1;
    }
  }

  const uniqueWordCount = uniqueWords.size;
  const avgSentenceWords = sentenceCount > 0 ? Math.round((wordCount / sentenceCount) * 10) / 10 : 0;
  const rawCoverage =
    uniqueWordCount > 0
      ? Math.round((1 - Math.min(advancedWordCount, uniqueWordCount) / uniqueWordCount) * 100)
      : 100;
  const knownCoveragePct = Math.max(50, Math.min(100, rawCoverage));

  let zone: ArticleReadabilityReport["zone"] = "sweet-spot";
  let zoneLabel = "黄金精读 i+1";
  if (knownCoveragePct >= 98 && avgSentenceWords < 22) {
    zone = "comfort";
    zoneLabel = "舒适泛读";
  } else if (knownCoveragePct < 90 || avgSentenceWords >= 28) {
    zone = "challenge";
    zoneLabel = "高难挑战";
  }

  return {
    wordCount,
    uniqueWordCount,
    sentenceCount,
    avgSentenceWords,
    longSentenceCount,
    knownCoveragePct,
    zone,
    zoneLabel,
  };
}

export interface DailyStudyPulse {
  todayLookups: number;
  todayHighlights: number;
  todayReadDocs: number;
  dueReviews: number;
  leechCount: number;
}

/**
 * Computes today's lightweight learning pulse for dashboard & reader nudges.
 */
export function computeDailyStudyPulse(state: KnowledgeState, now = new Date()): DailyStudyPulse {
  const todayKey = toLocalDateKey(now) || "";
  let todayLookups = 0;
  let todayHighlights = 0;
  let todayReadDocs = 0;
  let dueReviews = 0;
  let leechCount = 0;

  for (const l of state.lookupHistory) {
    if (toLocalDateKey(l.createdAt) === todayKey) todayLookups += 1;
  }
  for (const h of state.highlights) {
    if (toLocalDateKey(h.createdAt) === todayKey) todayHighlights += 1;
  }
  for (const doc of state.documents) {
    const prog = state.readingProgress?.[doc.id];
    const readAt = prog?.lastReadAt || doc.updatedAt;
    if (readAt && toLocalDateKey(readAt) === todayKey) {
      todayReadDocs += 1;
    }
  }
  for (const card of state.vocabCards) {
    if (isDueForReview(card.nextReviewAt)) dueReviews += 1;
    if (card.status !== "mastered" && (card.reviewCount || 0) >= 3 && (card.srsStage || 0) <= 1) {
      leechCount += 1;
    }
  }

  return {
    todayLookups,
    todayHighlights,
    todayReadDocs,
    dueReviews,
    leechCount,
  };
}

export function estimateRemainingMinutes(
  wordCount: number,
  progressPercent: number,
  wpm = 160
): number {
  const clampedPct = Math.max(0, Math.min(100, progressPercent));
  if (wordCount <= 0 || clampedPct >= 99) return 0;
  const remainingWords = Math.round(wordCount * ((100 - clampedPct) / 100));
  return Math.max(1, Math.round(remainingWords / Math.max(60, wpm)));
}
