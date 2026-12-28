import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  isWordAboveVocabLevel,
  lookupBuiltinPhrase,
  scanParagraphForPhrases,
  type PhraseLookupMatch,
} from "@/lib/guide-annotations";
import { canReadHkoup, lookupHkoupPhraseBrief } from "@/lib/hkoup";
import { generateLookupCandidates, loadBuiltinECDICT, type ECDICTBundle } from "@/lib/local-dictionary";
import { isNonTextParagraph } from "@/lib/media-blocks";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { hasJsonContentType, isSameOriginRequest } from "@/lib/security";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import type {
  GuideAdvancedWord,
  GuidePhraseAnnotation,
  GuideVocabLevel,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

const MAX_PHRASE_SCAN_CACHE = 120;
interface CachedPhraseScan {
  source: "oxford" | "dict";
  oxfordAvailable: boolean;
  phrasesByParagraph: Record<string, GuidePhraseAnnotation[]>;
  advancedWordsByParagraph: Record<string, GuideAdvancedWord[]>;
}
const phraseScanCache = new Map<string, CachedPhraseScan>();

function getCachedPhraseScan(key: string): CachedPhraseScan | undefined {
  const hit = phraseScanCache.get(key);
  if (!hit) return undefined;
  phraseScanCache.delete(key);
  phraseScanCache.set(key, hit);
  return hit;
}

function setCachedPhraseScan(key: string, value: CachedPhraseScan): void {
  if (phraseScanCache.has(key)) {
    phraseScanCache.delete(key);
  } else if (phraseScanCache.size >= MAX_PHRASE_SCAN_CACHE) {
    const oldest = phraseScanCache.keys().next().value;
    if (oldest !== undefined) phraseScanCache.delete(oldest);
  }
  phraseScanCache.set(key, value);
}

const VALID_VOCAB_LEVELS = new Set<GuideVocabLevel>([
  "off",
  "cet4",
  "cet6",
  "ielts",
  "gre",
  "collins2",
]);

function extractShortChineseGloss(rawTranslation: string): string {
  const firstLine = rawTranslation
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return "";
  const withoutPos = firstLine.replace(/^[a-z]+\.\s*/i, "").trim();
  const firstClause = withoutPos.split(/[；;，,]/)[0]?.trim() || withoutPos;
  return firstClause.slice(0, 14);
}

function scanAdvancedWordsInParagraph(
  paragraph: string,
  bundle: ECDICTBundle,
  level: GuideVocabLevel,
  coveredPhrases: GuidePhraseAnnotation[]
): GuideAdvancedWord[] {
  if (level === "off" || !paragraph) return [];
  const out: GuideAdvancedWord[] = [];
  const seenLemmas = new Set<string>();
  const re = /\b[A-Za-z][A-Za-z'-]{3,24}\b/g;
  let m: RegExpExecArray | null;

  while ((m = re.exec(paragraph)) !== null) {
    if (out.length >= 10) break;
    const rawWord = m[0];
    const start = m.index;
    const end = start + rawWord.length;

    // Skip ALL-CAPS acronyms and mid-sentence proper nouns
    if (/^[A-Z]{2,}$/.test(rawWord)) continue;
    if (start > 0 && /^[A-Z]/.test(rawWord) && !/[.!?]\s*$/.test(paragraph.slice(Math.max(0, start - 3), start))) {
      continue;
    }

    // Skip words already inside a matched phrase span
    if (
      coveredPhrases.some(
        (p) => typeof p.start === "number" && typeof p.end === "number" && start >= p.start && end <= p.end
      )
    ) {
      continue;
    }

    const lower = rawWord.toLowerCase();
    // Resolve base lemma via ECDICT forms table + morphological candidates (e.g. completed -> complete, operating -> operate, jobs -> job)
    const baseCandidates = [bundle.forms[lower], ...generateLookupCandidates(lower), lower]
      .filter((c): c is string => Boolean(c && c.trim().length >= 2))
      .map((c) => c.toLowerCase());
    const uniqueBases = Array.from(new Set(baseCandidates));

    // If ANY resolved base lemma is within the user's known level, do not flag this inflected form as an advanced word.
    let resolvedLemma = bundle.forms[lower] || lower;
    let resolvedEntry = bundle.entries[resolvedLemma] || bundle.entries[lower];
    let isKnownAtBase = false;
    for (const cand of uniqueBases) {
      const candEntry = bundle.entries[cand];
      if (!candEntry) continue;
      const candCollins = Number(candEntry[3]) || 0;
      const candOxford = candEntry[4] === 1;
      const candTags = candEntry[5] ? candEntry[5].split(/\s+/).filter(Boolean) : [];
      if (!isWordAboveVocabLevel(candTags, candCollins, candOxford, level)) {
        isKnownAtBase = true;
        break;
      }
      if (!resolvedEntry || (cand !== lower && cand.length < resolvedLemma.length)) {
        resolvedLemma = cand;
        resolvedEntry = candEntry;
      }
    }
    if (isKnownAtBase || !resolvedEntry) continue;

    const lemma = resolvedLemma;
    if (seenLemmas.has(lemma)) continue;

    const entry = resolvedEntry;
    const phonetic = entry[0] || undefined;
    const rawTrans = entry[1] || "";
    const collinsStars = Number(entry[3]) || 0;
    const oxford3000 = entry[4] === 1;
    const tags = entry[5] ? entry[5].split(/\s+/).filter(Boolean) : [];

    if (!isWordAboveVocabLevel(tags, collinsStars, oxford3000, level)) continue;

    const shortMeaning = extractShortChineseGloss(rawTrans);
    if (!shortMeaning) continue;

    seenLemmas.add(lemma);
    out.push({
      word: rawWord,
      lemma,
      start,
      end,
      shortMeaning,
      ...(phonetic ? { phonetic } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(collinsStars > 0 ? { collinsStars } : {}),
    });
  }

  return out;
}

async function isHkoupOwner(request: Request): Promise<boolean> {
  const owner = process.env.HKOUP_OWNER_ID;
  if (!owner || !process.env.HKOUP_DIR || !isSameOriginRequest(request)) return false;
  if (!request.headers.has("cookie") && !request.headers.has("authorization")) return false;
  const auth = await getAuthenticatedUser(request, { skipUsernameLookup: true }).catch(() => null);
  return canReadHkoup(auth?.user?.id, owner);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站请求" }, { status: 403, headers });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "请使用 application/json" }, { status: 415, headers });
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 256 * 1024) {
    return NextResponse.json({ error: "请求体过大（上限 256KB）" }, { status: 413, headers });
  }

  const rl = checkRateLimit(`dict-phrases:ip:${clientIpFromRequest(request)}`, {
    limit: 60,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
      { status: 429, headers: { ...headers, "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const body = await request.json();
    const rawList = Array.isArray(body?.paragraphs) ? body.paragraphs : [];
    const rawLevel = typeof body?.vocabLevel === "string" ? body.vocabLevel : "off";
    const vocabLevel: GuideVocabLevel = VALID_VOCAB_LEVELS.has(rawLevel as GuideVocabLevel)
      ? (rawLevel as GuideVocabLevel)
      : "off";

    const items = (rawList as { index?: unknown; text?: unknown }[])
      .filter(
        (p): p is { index: number; text: string } =>
          Boolean(p) &&
          typeof p.index === "number" &&
          Number.isInteger(p.index) &&
          p.index >= 0 &&
          typeof p.text === "string" &&
          p.text.trim().length > 0 &&
          !isNonTextParagraph(p.text)
      )
      .slice(0, 40);

    if (items.length === 0) {
      return NextResponse.json(
        { source: "dict", phrasesByParagraph: {}, advancedWordsByParagraph: {} },
        { headers }
      );
    }

    const useOxford = await isHkoupOwner(request);
    const cacheHash = crypto
      .createHash("sha256")
      .update(items.map((p) => `${p.index}:${p.text.slice(0, 4000)}`).join("\u0000"))
      .digest("hex")
      .slice(0, 24);
    const scanCacheKey = `${useOxford ? "ox" : "dt"}:${vocabLevel}:${cacheHash}`;
    const cachedScan = getCachedPhraseScan(scanCacheKey);
    if (cachedScan) {
      return NextResponse.json(cachedScan, { headers });
    }

    const ecdict = loadBuiltinECDICT();
    const ecdictForms = ecdict?.forms;
    let oxfordHits = 0;

    const lookupPhrase = (candidates: string[]): PhraseLookupMatch | null => {
      if (useOxford) {
        const ox = lookupHkoupPhraseBrief(candidates);
        if (ox) {
          oxfordHits++;
          return {
            headword: ox.headword,
            meaning: ox.meaning,
            kind: ox.kind,
            source: "oxford",
            edition: ox.edition,
          };
        }
      }
      return lookupBuiltinPhrase(candidates);
    };

    const phrasesByParagraph: Record<string, GuidePhraseAnnotation[]> = {};
    const advancedWordsByParagraph: Record<string, GuideAdvancedWord[]> = {};
    for (const { index, text } of items) {
      const sliced = text.slice(0, 4000);
      const matched = scanParagraphForPhrases(sliced, lookupPhrase, {
        extraForms: ecdictForms,
        maxPhrases: 10,
      });
      if (matched.length > 0) {
        phrasesByParagraph[String(index)] = matched;
      }
      if (ecdict && vocabLevel !== "off") {
        const adv = scanAdvancedWordsInParagraph(sliced, ecdict, vocabLevel, matched);
        if (adv.length > 0) {
          advancedWordsByParagraph[String(index)] = adv;
        }
      }
    }

    const payload: CachedPhraseScan = {
      source: useOxford && oxfordHits > 0 ? "oxford" : "dict",
      oxfordAvailable: useOxford,
      phrasesByParagraph,
      advancedWordsByParagraph,
    };
    setCachedPhraseScan(scanCacheKey, payload);
    return NextResponse.json(payload, { headers });
  } catch {
    return NextResponse.json({ error: "词组扫描失败" }, { status: 400, headers });
  }
}
