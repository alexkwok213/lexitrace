import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import zlib from "zlib";
import { lookupMdxDictionaries, type MdxEntryResult } from "./mdx-dictionary";

export type { MdxEntryResult };

const execFileAsync = promisify(execFile);

export interface DictionarySense {
  marker: string;
  definition: string;
  examples: string[];
}

export interface LocalDictResult {
  oxford?: import("./hkoup").OxfordEntry;
  found: boolean;
  word: string;
  matchedWord: string;
  source: "hkoup" | "builtin-ecdict" | "macos-dictionary" | "free-dictionary-api" | "none";
  sourceLabel: string;
  brPhonetic?: string;
  amPhonetic?: string;
  posSummary?: string;
  /** Built-in cross-platform metadata from MIT-licensed ECDICT */
  oxford3000?: boolean;
  collinsStars?: number;
  examTags?: string[];
  chineseMeanings?: string[];
  englishDefinitions?: string[];
  /** Numbered senses + bilingual examples (enriched on macOS or online fallback) */
  senses: DictionarySense[];
  /** Local drop-in MDX dictionaries loaded from dictionaries/mdx/ */
  mdxEntries?: MdxEntryResult[];
  installedMdxDicts?: string[];
  rawText: string;
}

type CompactECDICTEntry = [
  string, // 0: phonetic
  string, // 1: chinese translation (newline-separated)
  string, // 2: english definition (newline-separated)
  number, // 3: collins stars (0-5)
  number, // 4: oxford 3000 (0/1)
  string, // 5: space-separated tags (zk gk cet4 cet6 ky toefl ielts gre)
  string  // 6: exchange
];

export interface ECDICTBundle {
  entries: Record<string, CompactECDICTEntry>;
  forms: Record<string, string>;
}

const EXAM_TAG_LABELS: Record<string, string> = {
  zk: "中考",
  gk: "高考",
  cet4: "四级",
  cet6: "六级",
  ky: "考研",
  toefl: "托福",
  ielts: "雅思",
  gre: "GRE",
};

let cachedECDICT: ECDICTBundle | null | undefined = undefined;

export function loadBuiltinECDICT(): ECDICTBundle | null {
  if (cachedECDICT !== undefined) return cachedECDICT;
  try {
    const dictPath = path.join(process.cwd(), "dictionaries", "ecdict-core.json.gz");
    if (!fs.existsSync(dictPath)) {
      cachedECDICT = null;
      return null;
    }
    const gz = fs.readFileSync(dictPath);
    const jsonText = zlib.gunzipSync(gz).toString("utf-8");
    cachedECDICT = JSON.parse(jsonText) as ECDICTBundle;
    return cachedECDICT;
  } catch {
    cachedECDICT = null;
    return null;
  }
}

const MACOS_DICT_SCRIPT = `
import sys, ctypes, json
from ctypes import c_void_p, c_char_p, c_long, c_uint32, c_bool, Structure

CoreServices = ctypes.CDLL("/System/Library/Frameworks/CoreServices.framework/CoreServices")
CF = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")

class CFRange(Structure):
    _fields_ = [("location", c_long), ("length", c_long)]

CF.CFStringCreateWithCString.argtypes = [c_void_p, c_char_p, c_uint32]
CF.CFStringCreateWithCString.restype = c_void_p
CF.CFStringGetLength.argtypes = [c_void_p]
CF.CFStringGetLength.restype = c_long
CF.CFStringGetCString.argtypes = [c_void_p, c_char_p, c_long, c_uint32]
CF.CFStringGetCString.restype = c_bool
CoreServices.DCSCopyTextDefinition.argtypes = [c_void_p, c_void_p, CFRange]
CoreServices.DCSCopyTextDefinition.restype = c_void_p

kCFStringEncodingUTF8 = 0x08000100

def lookup(word):
    b = word.encode("utf-8")
    s = CF.CFStringCreateWithCString(None, b, kCFStringEncodingUTF8)
    if not s:
        return None
    res = CoreServices.DCSCopyTextDefinition(None, s, CFRange(0, CF.CFStringGetLength(s)))
    if not res:
        return None
    buf = ctypes.create_string_buffer(65536)
    if CF.CFStringGetCString(res, buf, 65536, kCFStringEncodingUTF8):
        return buf.value.decode("utf-8", errors="ignore")
    return None

for w in sys.argv[1:]:
    text = lookup(w)
    if text and text.strip():
        print(json.dumps({"matchedWord": w, "rawText": text.strip()}, ensure_ascii=False))
        sys.exit(0)
print(json.dumps({"matchedWord": "", "rawText": ""}, ensure_ascii=False))
`;

export function generateLookupCandidates(word: string): string[] {
  const clean = word.trim().replace(/^[^A-Za-z-]+|[^A-Za-z-]+$/g, "");
  const lower = clean.toLowerCase();
  const candidates = new Set<string>([lower, clean]);

  if (lower.endsWith("ies") && lower.length > 4) candidates.add(lower.slice(0, -3) + "y");
  if (lower.endsWith("ves") && lower.length > 4) {
    candidates.add(lower.slice(0, -3) + "f");
    candidates.add(lower.slice(0, -3) + "fe");
  }
  if (lower.endsWith("es") && lower.length > 4) candidates.add(lower.slice(0, -2));
  if (lower.endsWith("s") && !lower.endsWith("ss") && lower.length > 3) candidates.add(lower.slice(0, -1));
  if (lower.endsWith("ing") && lower.length > 5) {
    const stem = lower.slice(0, -3);
    candidates.add(stem);
    candidates.add(stem + "e");
    // Doubled final consonant before -ing (e.g. "shipping" -> "ship", "running" -> "run", "logging" -> "log")
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(stem)) {
      candidates.add(stem.slice(0, -1));
    }
  }
  if (lower.endsWith("ed") && lower.length > 4) {
    if (lower.endsWith("ied")) candidates.add(lower.slice(0, -3) + "y");
    const stem = lower.slice(0, -2);
    candidates.add(stem);
    candidates.add(lower.slice(0, -1));
    // Doubled final consonant before -ed (e.g. "shipped" -> "ship", "committed" -> "commit")
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(stem)) {
      candidates.add(stem.slice(0, -1));
    }
  }
  return Array.from(candidates).filter(Boolean);
}

export function lookupBuiltinECDICT(word: string): LocalDictResult | null {
  const bundle = loadBuiltinECDICT();
  if (!bundle) return null;

  const candidates = generateLookupCandidates(word);
  let matchedKey: string | null = null;

  for (const cand of candidates) {
    const low = cand.toLowerCase();
    if (bundle.entries[low]) {
      matchedKey = low;
      break;
    }
    if (bundle.forms[low] && bundle.entries[bundle.forms[low]]) {
      matchedKey = bundle.forms[low];
      break;
    }
  }

  if (!matchedKey) return null;
  const [phonetic, tr, def, collins, oxford, tagStr] = bundle.entries[matchedKey];
  const chineseMeanings = tr
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const englishDefinitions = def
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const examTags = tagStr
    ? tagStr
        .split(/\s+/)
        .map((t) => EXAM_TAG_LABELS[t.toLowerCase()] || "")
        .filter(Boolean)
    : [];

  const senses: DictionarySense[] = chineseMeanings.slice(0, 6).map((line, i) => ({
    marker: String(i + 1) + ".",
    definition: line,
    examples: [],
  }));

  return {
    found: true,
    word,
    matchedWord: matchedKey,
    source: "builtin-ecdict",
    sourceLabel: "内置离线词典（ECDICT · 跨平台）",
    brPhonetic: phonetic ? `/${phonetic}/` : undefined,
    oxford3000: oxford === 1,
    collinsStars: collins || 0,
    examTags,
    chineseMeanings,
    englishDefinitions,
    senses,
    rawText: [tr, def].filter(Boolean).join("\n"),
  };
}

function parseMacOSOxfordRawText(rawText: string) {
  const brMatch = rawText.match(/BrE\s+([^,|]+)/);
  const amMatch = rawText.match(/AmE\s+([^|]+)/);
  const brPhonetic = brMatch ? `/${brMatch[1].trim()}/` : undefined;
  const amPhonetic = amMatch ? `/${amMatch[1].trim()}/` : undefined;
  const fallbackIpa =
    !brPhonetic && !amPhonetic ? rawText.match(/\|\s*([^|]{2,40})\s*\|/)?.[1]?.trim() : undefined;

  const posMatches = rawText.match(
    /\b(noun|verb|adjective|adverb|preposition|conjunction|pronoun|exclamation|transitive verb|intransitive verb)\b/gi
  );
  const posSummary = posMatches
    ? Array.from(new Set(posMatches.map((p) => p.toLowerCase()))).slice(0, 3).join(" / ")
    : undefined;

  let body = rawText;
  const secondPipe = body.indexOf("|", body.indexOf("|") + 1);
  if (secondPipe >= 0 && secondPipe < 180) {
    body = body.slice(secondPipe + 1).trim();
  }

  const senses: DictionarySense[] = [];
  const senseChunks = body
    .split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const chunk of senseChunks.slice(0, 5)) {
    const markerMatch = chunk.match(/^([①②③④⑤⑥⑦⑧⑨⑩])\s*/);
    const marker = markerMatch ? markerMatch[1] : "•";
    const rest = markerMatch ? chunk.slice(markerMatch[0].length) : chunk;
    const parts = rest.split("▸").map((p) => p.trim()).filter(Boolean);
    const definition = (parts[0] || "").slice(0, 220);
    const examples = parts.slice(1, 3).map((ex) => ex.slice(0, 180));
    if (definition) {
      senses.push({ marker, definition, examples });
    }
  }

  return {
    brPhonetic: brPhonetic || (fallbackIpa ? `/${fallbackIpa}/` : undefined),
    amPhonetic,
    posSummary,
    senses,
  };
}

async function lookupMacOSNative(candidates: string[]) {
  if (process.platform !== "darwin") return null;
  try {
    const { stdout } = await execFileAsync(
      "python3",
      ["-c", MACOS_DICT_SCRIPT, ...candidates.slice(0, 4)],
      { timeout: 2500 }
    );
    const parsed = JSON.parse(stdout.trim()) as { matchedWord: string; rawText: string };
    if (!parsed.rawText) return null;
    return {
      matchedWord: parsed.matchedWord,
      rawText: parsed.rawText,
      ...parseMacOSOxfordRawText(parsed.rawText),
    };
  } catch {
    return null;
  }
}

async function lookupFreeDictionaryAPI(word: string): Promise<LocalDictResult | null> {
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const entry = Array.isArray(data) ? data[0] : null;
    if (!entry) return null;

    const senses: DictionarySense[] = [];
    const posList: string[] = [];
    for (const m of entry.meanings || []) {
      if (m.partOfSpeech) posList.push(m.partOfSpeech);
      for (const def of (m.definitions || []).slice(0, 2)) {
        senses.push({
          marker: m.partOfSpeech || "•",
          definition: def.definition,
          examples: def.example ? [def.example] : [],
        });
      }
    }

    return {
      found: senses.length > 0,
      word,
      matchedWord: entry.word || word,
      source: "free-dictionary-api",
      sourceLabel: "Free Dictionary (在线兜底)",
      brPhonetic: entry.phonetic || entry.phonetics?.find((p: { text?: string }) => p.text)?.text,
      posSummary: posList.slice(0, 3).join(" / "),
      senses: senses.slice(0, 5),
      rawText: senses.map((s) => `${s.marker}: ${s.definition}`).join("\n"),
    };
  } catch {
    return null;
  }
}

export async function lookupLocalDictionary(word: string): Promise<LocalDictResult> {
  const candidates = generateLookupCandidates(word);
  if (candidates.length === 0) {
    return {
      found: false,
      word,
      matchedWord: "",
      source: "none",
      sourceLabel: "未收录",
      senses: [],
      rawText: "",
    };
  }

  // 1. Cross-platform Built-in Offline Dictionary (Windows / macOS / Linux, < 1ms)
  const builtin = lookupBuiltinECDICT(word);
  const lookupKeys = builtin ? [builtin.matchedWord, ...candidates] : candidates;

  // 2. Local drop-in MDX dictionaries from dictionaries/mdx/ (cross-platform offline)
  const mdxLookup = lookupMdxDictionaries(lookupKeys);

  // 3. Optional macOS native Oxford Dictionary enrichment (bilingual examples + BrE/AmE)
  const macEnrich = await lookupMacOSNative(lookupKeys);

  const mdxSuffix =
    mdxLookup.entries.length > 0 ? ` + ${mdxLookup.entries.length} 本 MDX 词库` : "";

  if (builtin) {
    return {
      ...builtin,
      sourceLabel: macEnrich
        ? `内置离线词典（ECDICT + 本机牛津例句${mdxSuffix}）`
        : `内置离线词典（ECDICT${mdxSuffix} · 全平台离线）`,
      brPhonetic: macEnrich?.brPhonetic || builtin.brPhonetic,
      amPhonetic: macEnrich?.amPhonetic || builtin.amPhonetic,
      posSummary: macEnrich?.posSummary || builtin.posSummary,
      senses: macEnrich && macEnrich.senses.length > 0 ? macEnrich.senses : builtin.senses,
      mdxEntries: mdxLookup.entries,
      installedMdxDicts: mdxLookup.installedDicts,
    };
  }

  if (mdxLookup.entries.length > 0) {
    return {
      found: true,
      word,
      matchedWord: mdxLookup.entries[0].matchedWord || word,
      source: "builtin-ecdict",
      sourceLabel: `本地 MDX 词库（${mdxLookup.entries.map((e) => e.dictName).join(" / ")}）`,
      brPhonetic: macEnrich?.brPhonetic,
      amPhonetic: macEnrich?.amPhonetic,
      posSummary: macEnrich?.posSummary,
      senses: macEnrich?.senses || [],
      mdxEntries: mdxLookup.entries,
      installedMdxDicts: mdxLookup.installedDicts,
      rawText: "",
    };
  }

  if (macEnrich && macEnrich.senses.length > 0) {
    return {
      found: true,
      word,
      matchedWord: macEnrich.matchedWord || word,
      source: "macos-dictionary",
      sourceLabel: "macOS 系统词典",
      brPhonetic: macEnrich.brPhonetic,
      amPhonetic: macEnrich.amPhonetic,
      posSummary: macEnrich.posSummary,
      senses: macEnrich.senses,
      mdxEntries: mdxLookup.entries,
      installedMdxDicts: mdxLookup.installedDicts,
      rawText: macEnrich.rawText.slice(0, 3000),
    };
  }

  // 4. Online fallback for rare/new words
  for (const cand of candidates.slice(0, 2)) {
    const online = await lookupFreeDictionaryAPI(cand);
    if (online && online.found) {
      return { ...online, mdxEntries: mdxLookup.entries, installedMdxDicts: mdxLookup.installedDicts };
    }
  }

  return {
    found: false,
    word,
    matchedWord: "",
    source: "none",
    sourceLabel: "词典未收录",
    senses: [],
    mdxEntries: mdxLookup.entries,
    installedMdxDicts: mdxLookup.installedDicts,
    rawText: "",
  };
}
