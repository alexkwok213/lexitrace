import { isFalsePositivePhraseInContext } from "./contextual-gloss";
import type {
  GuideDiscourseKind,
  GuideDiscourseMarker,
  GuideNuancedWord,
  GuideParagraphQuiz,
  GuidePhraseAnnotation,
  GuidePhraseKind,
  GuideReferenceItem,
  GuideStructureAnnotation,
  GuideStructureSegment,
  GuideStyle,
  GuideVocabLevel,
  ParagraphGuideAnnotation,
} from "./types";

export interface PhraseLookupMatch {
  headword: string;
  meaning: string;
  kind?: GuidePhraseKind;
  source: "oxford" | "dict";
  edition?: string;
}

interface BuiltinPhraseEntry {
  meaning: string;
  kind: GuidePhraseKind;
}

/**
 * Curated high-frequency English phrasal verbs, idioms, discourse markers, and academic collocations.
 * Used as a fast zero-cost fallback when Oxford MDX is unavailable, and to supplement Oxford hits
 * for common multi-word connectors.
 */
export const BUILTIN_PHRASES: Record<string, BuiltinPhraseEntry> = {
  // Discourse & logical connectors
  "in terms of": { meaning: "就……而言；在……方面", kind: "phrase" },
  "as a result": { meaning: "因此；结果", kind: "phrase" },
  "as a result of": { meaning: "由于；作为……的结果", kind: "phrase" },
  "on the other hand": { meaning: "另一方面", kind: "phrase" },
  "on the one hand": { meaning: "一方面", kind: "phrase" },
  "in addition": { meaning: "此外；另外", kind: "phrase" },
  "in addition to": { meaning: "除……之外（还）", kind: "phrase" },
  "as well as": { meaning: "以及；除……之外还", kind: "phrase" },
  "rather than": { meaning: "而不是；宁愿……也不", kind: "phrase" },
  "instead of": { meaning: "代替；而不是", kind: "phrase" },
  "due to": { meaning: "由于；归因于", kind: "phrase" },
  "owing to": { meaning: "由于；因为", kind: "phrase" },
  "in order to": { meaning: "为了", kind: "phrase" },
  "so as to": { meaning: "为了；以便", kind: "phrase" },
  "regardless of": { meaning: "不管；不顾", kind: "phrase" },
  "in spite of": { meaning: "尽管；不管", kind: "phrase" },
  "even though": { meaning: "即使；尽管", kind: "phrase" },
  "even if": { meaning: "即使；就算", kind: "phrase" },
  "as long as": { meaning: "只要", kind: "phrase" },
  "as soon as": { meaning: "一……就……", kind: "phrase" },
  "as far as": { meaning: "就……而言；远至", kind: "phrase" },
  "as opposed to": { meaning: "与……截然相反；而非", kind: "phrase" },
  "by contrast": { meaning: "相比之下；与之相反", kind: "phrase" },
  "in contrast": { meaning: "相比之下；形成对比", kind: "phrase" },
  "in contrast to": { meaning: "与……形成对比", kind: "phrase" },
  "for instance": { meaning: "例如", kind: "phrase" },
  "for example": { meaning: "例如", kind: "phrase" },
  "in particular": { meaning: "尤其；特别", kind: "phrase" },
  "in other words": { meaning: "换句话说", kind: "phrase" },
  "in fact": { meaning: "事实上；实际上", kind: "phrase" },
  "in general": { meaning: "总的来说；一般而言", kind: "phrase" },
  "in short": { meaning: "简而言之", kind: "phrase" },
  "in brief": { meaning: "简言之", kind: "phrase" },
  "in essence": { meaning: "本质上；实质上", kind: "phrase" },
  "in effect": { meaning: "实际上；生效", kind: "phrase" },
  "in practice": { meaning: "在实践中；实际上", kind: "phrase" },
  "in theory": { meaning: "在理论上", kind: "phrase" },
  "in turn": { meaning: "反过来；依次", kind: "phrase" },
  "in light of": { meaning: "鉴于；考虑到", kind: "phrase" },
  "in response to": { meaning: "作为对……的回应", kind: "phrase" },
  "in favor of": { meaning: "赞成；有利于", kind: "phrase" },
  "in favour of": { meaning: "赞成；有利于", kind: "phrase" },
  "in line with": { meaning: "与……一致；符合", kind: "phrase" },
  "with respect to": { meaning: "关于；就……而言", kind: "phrase" },
  "with regard to": { meaning: "关于；至于", kind: "phrase" },
  "according to": { meaning: "根据；按照", kind: "phrase" },
  "apart from": { meaning: "除……之外", kind: "phrase" },
  "aside from": { meaning: "除……之外", kind: "phrase" },
  "on top of": { meaning: "除……之外还；在……之上", kind: "phrase" },
  "on the whole": { meaning: "总体上；大体来说", kind: "phrase" },
  "at the same time": { meaning: "同时", kind: "phrase" },
  "at least": { meaning: "至少", kind: "phrase" },
  "at most": { meaning: "至多", kind: "phrase" },
  "so far": { meaning: "迄今为止", kind: "phrase" },
  "no longer": { meaning: "不再", kind: "phrase" },
  "by no means": { meaning: "绝不；决非", kind: "idiom" },
  "to some extent": { meaning: "在某种程度上", kind: "phrase" },
  "for the sake of": { meaning: "为了……的缘故", kind: "phrase" },
  "on behalf of": { meaning: "代表", kind: "phrase" },
  "when it comes to": { meaning: "当谈及；就……而言", kind: "idiom" },

  // Phrasal verbs
  "take place": { meaning: "发生；举行", kind: "phrasal-verb" },
  "take over": { meaning: "接管；接任", kind: "phrasal-verb" },
  "take off": { meaning: "起飞；迅速流行；脱下", kind: "phrasal-verb" },
  "take up": { meaning: "开始从事；占据（时间/空间）", kind: "phrasal-verb" },
  "take on": { meaning: "承担；呈现；雇用", kind: "phrasal-verb" },
  "take advantage of": { meaning: "利用；占……的便宜", kind: "collocation" },
  "take into account": { meaning: "考虑到；把……纳入考量", kind: "collocation" },
  "take for granted": { meaning: "认为……理所当然", kind: "idiom" },
  "turn out": { meaning: "结果是；证明是；出席", kind: "phrasal-verb" },
  "turn into": { meaning: "变成；转化为", kind: "phrasal-verb" },
  "turn down": { meaning: "拒绝；调低", kind: "phrasal-verb" },
  "turn to": { meaning: "求助于；转向", kind: "phrasal-verb" },
  "turn up": { meaning: "出现；调高", kind: "phrasal-verb" },
  "come up with": { meaning: "想出；提出（主意/方案）", kind: "phrasal-verb" },
  "come across": { meaning: "偶然遇到；给人的印象是", kind: "phrasal-verb" },
  "come down to": { meaning: "归结为；实质上是", kind: "phrasal-verb" },
  "figure out": { meaning: "弄清楚；想出；算出", kind: "phrasal-verb" },
  "carry out": { meaning: "执行；开展；实施", kind: "phrasal-verb" },
  "end up": { meaning: "最终成为；结果落得", kind: "phrasal-verb" },
  "wind up": { meaning: "最终落得；结束", kind: "phrasal-verb" },
  "point out": { meaning: "指出；指明", kind: "phrasal-verb" },
  "break down": { meaning: "分解；出故障；崩溃", kind: "phrasal-verb" },
  "break through": { meaning: "突破；取得重大进展", kind: "phrasal-verb" },
  "bring about": { meaning: "引起；导致；带来", kind: "phrasal-verb" },
  "bring up": { meaning: "提出（话题）；抚养", kind: "phrasal-verb" },
  "call for": { meaning: "呼吁；需要；要求", kind: "phrasal-verb" },
  "catch up": { meaning: "赶上；追上", kind: "phrasal-verb" },
  "catch up with": { meaning: "赶上；追平", kind: "phrasal-verb" },
  "check out": { meaning: "查看；结账离开", kind: "phrasal-verb" },
  "cut down": { meaning: "削减；减少", kind: "phrasal-verb" },
  "cut off": { meaning: "切断；中断", kind: "phrasal-verb" },
  "deal with": { meaning: "处理；应对；涉及", kind: "phrasal-verb" },
  "depend on": { meaning: "取决于；依赖", kind: "phrasal-verb" },
  "rely on": { meaning: "依赖；依靠", kind: "phrasal-verb" },
  "fall apart": { meaning: "崩溃；瓦解；散架", kind: "phrasal-verb" },
  "fall behind": { meaning: "落后", kind: "phrasal-verb" },
  "find out": { meaning: "查明；发现", kind: "phrasal-verb" },
  "get rid of": { meaning: "摆脱；除去", kind: "phrasal-verb" },
  "get over": { meaning: "克服；从……中恢复", kind: "phrasal-verb" },
  "give up": { meaning: "放弃", kind: "phrasal-verb" },
  "give in": { meaning: "屈服；让步", kind: "phrasal-verb" },
  "give rise to": { meaning: "引起；导致", kind: "collocation" },
  "go through": { meaning: "经历；仔细检查；通过", kind: "phrasal-verb" },
  "hold on": { meaning: "坚持；等一下；抓紧", kind: "phrasal-verb" },
  "hold back": { meaning: "抑制；阻碍；隐瞒", kind: "phrasal-verb" },
  "keep up with": { meaning: "跟上；与……同步", kind: "phrasal-verb" },
  "keep track of": { meaning: "追踪；掌握……的动态", kind: "collocation" },
  "lead to": { meaning: "导致；通向", kind: "phrasal-verb" },
  "leave out": { meaning: "遗漏；忽略", kind: "phrasal-verb" },
  "line up": { meaning: "排队；安排好；对齐", kind: "phrasal-verb" },
  "look into": { meaning: "调查；研究", kind: "phrasal-verb" },
  "look forward to": { meaning: "期待；盼望", kind: "phrasal-verb" },
  "look up": { meaning: "查阅；好转", kind: "phrasal-verb" },
  "make up": { meaning: "组成；编造；弥补", kind: "phrasal-verb" },
  "make up for": { meaning: "弥补；补偿", kind: "phrasal-verb" },
  "make sense": { meaning: "有道理；讲得通", kind: "collocation" },
  "move on": { meaning: "继续前进；转换话题", kind: "phrasal-verb" },
  "narrow down": { meaning: "缩小（范围）", kind: "phrasal-verb" },
  "pay off": { meaning: "取得回报；还清", kind: "phrasal-verb" },
  "pay attention to": { meaning: "注意；关注", kind: "collocation" },
  "pick up": { meaning: "捡起；学会；接人；好转", kind: "phrasal-verb" },
  "pull off": { meaning: "成功做到（难事）", kind: "phrasal-verb" },
  "put off": { meaning: "推迟；使反感", kind: "phrasal-verb" },
  "put forward": { meaning: "提出（建议/观点）", kind: "phrasal-verb" },
  "rule out": { meaning: "排除（可能性）", kind: "phrasal-verb" },
  "run into": { meaning: "偶然遇到；遭遇（困难）", kind: "phrasal-verb" },
  "run out of": { meaning: "用完；耗尽", kind: "phrasal-verb" },
  "scale up": { meaning: "扩大规模", kind: "phrasal-verb" },
  "set up": { meaning: "建立；设立；配置", kind: "phrasal-verb" },
  "set out": { meaning: "出发；着手；阐明", kind: "phrasal-verb" },
  "settle for": { meaning: "勉强接受；将就", kind: "phrasal-verb" },
  "show up": { meaning: "出现；露面", kind: "phrasal-verb" },
  "shut down": { meaning: "关闭；停机；停业", kind: "phrasal-verb" },
  "slow down": { meaning: "减速；放缓", kind: "phrasal-verb" },
  "sort out": { meaning: "整理；解决；理清", kind: "phrasal-verb" },
  "spell out": { meaning: "详细说明；讲清楚", kind: "phrasal-verb" },
  "stand out": { meaning: "脱颖而出；显眼", kind: "phrasal-verb" },
  "stand for": { meaning: "代表；象征；容忍", kind: "phrasal-verb" },
  "stick to": { meaning: "坚持；紧守", kind: "phrasal-verb" },
  "sum up": { meaning: "总结；概括", kind: "phrasal-verb" },
  "think through": { meaning: "深思熟虑；想透", kind: "phrasal-verb" },
  "walk through": { meaning: "逐步演练；详细讲解", kind: "phrasal-verb" },
  "work out": { meaning: "解决；算出；奏效；锻炼", kind: "phrasal-verb" },
  "wrap up": { meaning: "圆满结束；总结收尾", kind: "phrasal-verb" },
  "zero in on": { meaning: "聚焦于；瞄准", kind: "phrasal-verb" },

  // Idioms & high-value collocations
  "at stake": { meaning: "处于危急关头；攸关成败", kind: "idiom" },
  "behind the scenes": { meaning: "在幕后；暗中", kind: "idiom" },
  "in the long run": { meaning: "从长远来看", kind: "idiom" },
  "in the short run": { meaning: "从短期来看", kind: "idiom" },
  "rule of thumb": { meaning: "经验法则；粗略估算方法", kind: "idiom" },
  "from scratch": { meaning: "从零开始；白手起家", kind: "idiom" },
  "more or less": { meaning: "或多或少；大约", kind: "idiom" },
  "sooner or later": { meaning: "迟早；早晚", kind: "idiom" },
  "out of date": { meaning: "过时的；陈旧的", kind: "idiom" },
  "up to date": { meaning: "最新的；现代的", kind: "idiom" },
  "out of the question": { meaning: "不可能的；毫无疑问不在考虑之列", kind: "idiom" },
  "on purpose": { meaning: "故意地", kind: "idiom" },
  "by chance": { meaning: "偶然；碰巧", kind: "idiom" },
  "in advance": { meaning: "提前；预先", kind: "phrase" },
  "in charge of": { meaning: "负责；掌管", kind: "phrase" },
  "in detail": { meaning: "详细地", kind: "phrase" },
  "play a role": { meaning: "发挥作用；扮演角色", kind: "collocation" },
  "make a difference": { meaning: "产生影响；起重要作用", kind: "collocation" },
  "a wide range of": { meaning: "广泛的；各种各样的", kind: "collocation" },
  "a great deal of": { meaning: "大量的", kind: "collocation" },
  "a handful of": { meaning: "少数的；一把", kind: "collocation" },
  "a matter of": { meaning: "……的问题；仅仅是", kind: "phrase" },
  "under way": { meaning: "正在进行中", kind: "phrase" },
  "to the point": { meaning: "切题；中肯；直截了当", kind: "idiom" },
  "bottleneck": { meaning: "瓶颈", kind: "phrase" },
  "status quo": { meaning: "现状", kind: "idiom" },
  "silver bullet": { meaning: "灵丹妙药；一招制胜的方案", kind: "idiom" },
  "double-edged sword": { meaning: "双刃剑", kind: "idiom" },
  "tip of the iceberg": { meaning: "冰山一角", kind: "idiom" },
  "low-hanging fruit": { meaning: "唾手可得的成果；容易摘取的目标", kind: "idiom" },
  "paradigm shift": { meaning: "范式转变；根本性变革", kind: "collocation" },
  "diminishing returns": { meaning: "边际收益递减", kind: "collocation" },
  "on the contrary": { meaning: "相反；正相反", kind: "phrase" },
  "in the wake of": { meaning: "紧随……之后；作为……的后果", kind: "phrase" },
  "at the expense of": { meaning: "以……为代价", kind: "phrase" },
  "on the grounds that": { meaning: "基于……理由；因为", kind: "phrase" },
  "by the same token": { meaning: "同理；出于同样原因", kind: "idiom" },
  "to that end": { meaning: "为此；为了达到该目的", kind: "phrase" },
  "all else being equal": { meaning: "在其他条件相同的情况下", kind: "idiom" },
  "in the same vein": { meaning: "本着同样思路；类似地", kind: "idiom" },
  "to put it another way": { meaning: "换句话说；换言之", kind: "phrase" },
  "for all intents and purposes": { meaning: "实际上；几乎在所有方面", kind: "idiom" },
  "at first glance": { meaning: "乍一看；初看之下", kind: "phrase" },
  "by extension": { meaning: "推而广之；由此引申", kind: "phrase" },
  "in its own right": { meaning: "凭自身实力；本身就", kind: "idiom" },
  "at face value": { meaning: "按字面意思；照表面看", kind: "idiom" },
  "across the board": { meaning: "全面地；一视同仁地", kind: "idiom" },
  "all things considered": { meaning: "综合来看；通盘考虑", kind: "phrase" },
  "to be sure": { meaning: "诚然；不可否认", kind: "phrase" },
  "case in point": { meaning: "恰当的例证", kind: "idiom" },
  "in hindsight": { meaning: "事后看来", kind: "phrase" },
  "by and large": { meaning: "总体来说；大体上", kind: "idiom" },
};

/** Irregular English verb forms -> base lemma for phrasal verb matching */
const IRREGULAR_VERB_LEMMAS: Record<string, string> = {
  began: "begin", begun: "begin",
  broke: "break", broken: "break",
  brought: "bring",
  built: "build",
  bought: "buy",
  caught: "catch",
  came: "come",
  cut: "cut",
  dealt: "deal",
  did: "do", done: "do",
  drew: "draw", drawn: "draw",
  drove: "drive", driven: "drive",
  fell: "fall", fallen: "fall",
  felt: "feel",
  found: "find",
  flew: "fly", flown: "fly",
  forgot: "forget", forgotten: "forget",
  got: "get", gotten: "get",
  gave: "give", given: "give",
  went: "go", gone: "go",
  grew: "grow", grown: "grow",
  had: "have", has: "have",
  heard: "hear",
  held: "hold",
  kept: "keep",
  knew: "know", known: "know",
  laid: "lay",
  led: "lead",
  left: "leave",
  let: "let",
  lost: "lose",
  made: "make",
  meant: "mean",
  met: "meet",
  paid: "pay",
  put: "put",
  ran: "run",
  said: "say",
  saw: "see", seen: "see",
  sold: "sell",
  sent: "send",
  set: "set",
  shook: "shake", shaken: "shake",
  shot: "shoot",
  showed: "show", shown: "show",
  shut: "shut",
  sat: "sit",
  spoke: "speak", spoken: "speak",
  spent: "spend",
  spelt: "spell",
  stood: "stand",
  stuck: "stick",
  struck: "strike",
  took: "take", taken: "take",
  taught: "teach",
  told: "tell",
  thought: "think",
  threw: "throw", thrown: "throw",
  understood: "understand",
  wore: "wear", worn: "wear",
  won: "win",
  wound: "wind",
  wrote: "write", written: "write",
};

/** Stopword-only bigrams that are grammatical glue rather than meaningful phrases */
const TRIVIAL_PHRASE_STOPWORDS = new Set([
  "a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "from", "with", "into",
  "and", "or", "but", "if", "that", "this", "these", "those", "it", "its", "is", "are",
  "was", "were", "be", "been", "being", "have", "has", "had", "do", "does", "did",
  "will", "would", "can", "could", "should", "may", "might", "must", "not", "no",
  "we", "you", "they", "he", "she", "i", "my", "your", "our", "their", "his", "her",
  "who", "which", "what", "when", "where", "how", "why", "as", "so", "than", "then",
  "there", "here", "all", "some", "any", "each", "more", "most", "very", "just",
]);

/** Explicit allowlist of 2-word functional/discourse phrases made of short words */
const ALLOWED_SHORT_FUNCTIONAL_PHRASES = new Set([
  "in fact", "in turn", "in short", "in brief", "so far", "at least", "at most",
  "due to", "no longer", "even though", "even if", "as if", "as though",
  "rather than", "instead of", "by far", "at all", "at once", "for now",
  "up to", "as for", "such as", "now that", "so that",
]);

function lemmatizeFirstWord(word: string, extraForms?: Record<string, string>): string[] {
  const low = word.toLowerCase();
  const out = new Set<string>([low]);
  if (IRREGULAR_VERB_LEMMAS[low]) out.add(IRREGULAR_VERB_LEMMAS[low]);
  if (extraForms?.[low]) out.add(extraForms[low].toLowerCase());

  if (low.endsWith("ies") && low.length > 4) out.add(low.slice(0, -3) + "y");
  if (low.endsWith("es") && low.length > 4) out.add(low.slice(0, -2));
  if (low.endsWith("s") && !low.endsWith("ss") && low.length > 3) out.add(low.slice(0, -1));
  if (low.endsWith("ied") && low.length > 4) out.add(low.slice(0, -3) + "y");
  if (low.endsWith("ed") && low.length > 4) {
    const stem = low.slice(0, -2);
    out.add(stem);
    out.add(low.slice(0, -1));
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(stem)) {
      out.add(stem.slice(0, -1));
    }
  }
  if (low.endsWith("ing") && low.length > 5) {
    const stem = low.slice(0, -3);
    out.add(stem);
    out.add(stem + "e");
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxyz])\1$/.test(stem)) {
      out.add(stem.slice(0, -1));
    }
  }
  return Array.from(out);
}

export function isTrivialNonPhrase(candidate: string): boolean {
  const norm = candidate.trim().toLowerCase().replace(/\s+/g, " ");
  if (!norm || !norm.includes(" ")) return true;
  if (ALLOWED_SHORT_FUNCTIONAL_PHRASES.has(norm)) return false;
  const words = norm.split(" ");
  if (words.length < 2) return true;
  if (words.every((w) => TRIVIAL_PHRASE_STOPWORDS.has(w))) return true;
  // Filter 2-word sequences that start or end with a pure article/determiner like "the model" or "of a"
  if (
    words.length === 2 &&
    (["the", "a", "an", "this", "that", "these", "those", "my", "our", "your", "their", "his", "her", "its"].includes(words[0]) ||
      ["the", "a", "an", "and", "or", "but", "if", "that"].includes(words[1]))
  ) {
    return true;
  }
  return false;
}

export function lookupBuiltinPhrase(candidates: string[]): PhraseLookupMatch | null {
  for (const cand of candidates) {
    const key = cand.trim().toLowerCase().replace(/\s+/g, " ");
    const hit = BUILTIN_PHRASES[key];
    if (hit) {
      return {
        headword: key,
        meaning: hit.meaning,
        kind: hit.kind,
        source: "dict",
      };
    }
  }
  return null;
}

interface WordToken {
  text: string;
  start: number;
  end: number;
}

const TOKEN_RE = /[A-Za-z][A-Za-z'-]*/g;

function tokenizeParagraphWords(paragraph: string): WordToken[] {
  const tokens: WordToken[] = [];
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(paragraph)) !== null) {
    tokens.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return tokens;
}

/**
 * Resolves overlapping phrase annotations using longest-match-first greedy selection,
 * returning non-overlapping spans sorted by `start` ascending.
 */
export function resolveNonOverlappingPhrases(
  items: GuidePhraseAnnotation[]
): GuidePhraseAnnotation[] {
  const withBounds = items.filter(
    (p): p is GuidePhraseAnnotation & { start: number; end: number } =>
      typeof p.start === "number" && typeof p.end === "number" && p.end > p.start
  );
  const sourcePriority: Record<GuidePhraseAnnotation["source"], number> = {
    oxford: 3,
    ai: 2,
    dict: 1,
  };
  const ranked = [...withBounds].sort((a, b) => {
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    const srcDiff = sourcePriority[b.source] - sourcePriority[a.source];
    if (srcDiff !== 0) return srcDiff;
    return a.start - b.start;
  });

  const chosen: (GuidePhraseAnnotation & { start: number; end: number })[] = [];
  for (const item of ranked) {
    const overlaps = chosen.some((c) => item.start < c.end && item.end > c.start);
    if (!overlaps) chosen.push(item);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

const SEPARABLE_PHRASAL_VERBS = new Set<string>([
  "back up", "blow up", "break down", "bring up", "call off", "carry out",
  "check out", "clean up", "clear up", "close down", "cross out", "cut off",
  "draw up", "figure out", "fill out", "find out", "give up", "hand out",
  "hold back", "keep up", "lay off", "leave out", "look up", "make up",
  "narrow down", "open up", "pass on", "pay off", "phase out", "pick up",
  "pin down", "point out", "pull off", "put off", "roll out", "rule out",
  "scale up", "send out", "set up", "shut down", "sort out", "spell out",
  "sum up", "take on", "take over", "tear down", "throw away", "track down",
  "try out", "turn down", "turn into", "use up", "wear out", "weigh up",
  "work out", "write down",
]);

const SEPARABLE_PARTICLES = new Set<string>([
  "up", "down", "out", "off", "over", "on", "back", "away", "into",
]);

const CLAUSE_BREAK_WORDS = new Set<string>([
  "that", "which", "who", "whom", "whose", "when", "where", "while",
  "because", "although", "though", "if", "unless", "since", "and", "but", "or",
]);

/**
 * Scans a single English paragraph for 2–4 word contiguous phrases/idioms/phrasal verbs
 * plus separable phrasal verbs (e.g. "turn the offer down", "figure it out") using
 * the supplied lookup function (Oxford MDX and/or built-in phrase bank).
 */
export function scanParagraphForPhrases(
  paragraph: string,
  lookupPhrase: (candidates: string[]) => PhraseLookupMatch | null,
  options?: { extraForms?: Record<string, string>; maxPhrases?: number }
): GuidePhraseAnnotation[] {
  if (!paragraph || paragraph.length < 5) return [];
  const tokens = tokenizeParagraphWords(paragraph);
  if (tokens.length < 2) return [];

  const maxPhrases = options?.maxPhrases ?? 12;
  const rawMatches: GuidePhraseAnnotation[] = [];

  for (let i = 0; i < tokens.length; i++) {
    // 1. Contiguous 2–4 word spans
    for (let n = 4; n >= 2; n--) {
      const endIdx = i + n - 1;
      if (endIdx >= tokens.length) continue;

      // Ensure tokens are strictly contiguous (separated only by spaces, no commas/periods/parentheses)
      let contiguous = true;
      for (let k = i; k < endIdx; k++) {
        const gap = paragraph.slice(tokens[k].end, tokens[k + 1].start);
        if (!/^\s+$/.test(gap)) {
          contiguous = false;
          break;
        }
      }
      if (!contiguous) continue;

      const sliceTokens = tokens.slice(i, endIdx + 1);
      const exactText = paragraph.slice(sliceTokens[0].start, sliceTokens[sliceTokens.length - 1].end);
      const exactLower = sliceTokens.map((t) => t.text.toLowerCase()).join(" ");
      if (isTrivialNonPhrase(exactLower)) continue;

      // Build lookup candidates: exact lowercase + lemmatized first word (for inflected phrasal verbs)
      const firstLemmas = lemmatizeFirstWord(sliceTokens[0].text, options?.extraForms);
      const rest = sliceTokens
        .slice(1)
        .map((t) => t.text.toLowerCase())
        .join(" ");
      const candidates: string[] = [];
      const seen = new Set<string>();
      for (const fl of firstLemmas) {
        const cand = `${fl} ${rest}`;
        if (!seen.has(cand) && !isTrivialNonPhrase(cand)) {
          seen.add(cand);
          candidates.push(cand);
        }
      }
      if (candidates.length === 0) continue;

      const hit = lookupPhrase(candidates);
      if (hit) {
        const spanStart = sliceTokens[0].start;
        const spanEnd = sliceTokens[sliceTokens.length - 1].end;
        if (isFalsePositivePhraseInContext(hit.headword, paragraph, spanStart, spanEnd)) {
          continue;
        }
        rawMatches.push({
          text: exactText,
          lemma: hit.headword,
          meaning: hit.meaning,
          kind: hit.kind || "phrase",
          source: hit.source,
          ...(hit.edition ? { edition: hit.edition } : {}),
          start: spanStart,
          end: spanEnd,
        });
      }
    }

    // 2. Separable phrasal verbs with 1–3 intervening object words (e.g. "turn the offer down", "figure it out")
    const firstLemmas = lemmatizeFirstWord(tokens[i].text, options?.extraForms);
    for (let gapWords = 1; gapWords <= 3; gapWords++) {
      const particleIdx = i + gapWords + 1;
      if (particleIdx >= tokens.length) break;
      const particleLower = tokens[particleIdx].text.toLowerCase();
      if (!SEPARABLE_PARTICLES.has(particleLower)) continue;

      // Ensure no clause-breaking punctuation or conjunctions between verb and particle
      let validGap = true;
      for (let k = i; k < particleIdx; k++) {
        const between = paragraph.slice(tokens[k].end, tokens[k + 1].start);
        if (!/^\s+$/.test(between)) {
          validGap = false;
          break;
        }
        if (k > i && CLAUSE_BREAK_WORDS.has(tokens[k].text.toLowerCase())) {
          validGap = false;
          break;
        }
      }
      if (!validGap) continue;

      const sepCandidates: string[] = [];
      for (const fl of firstLemmas) {
        const pair = `${fl} ${particleLower}`;
        if (SEPARABLE_PHRASAL_VERBS.has(pair)) sepCandidates.push(pair);
      }
      if (sepCandidates.length === 0) continue;

      const hit = lookupPhrase(sepCandidates);
      if (hit) {
        const exactText = paragraph.slice(tokens[i].start, tokens[particleIdx].end);
        rawMatches.push({
          text: exactText,
          lemma: hit.headword,
          meaning: hit.meaning,
          kind: "phrasal-verb",
          source: hit.source,
          ...(hit.edition ? { edition: hit.edition } : {}),
          separable: true,
          start: tokens[i].start,
          end: tokens[particleIdx].end,
        });
        break;
      }
    }
  }

  return resolveNonOverlappingPhrases(rawMatches).slice(0, maxPhrases);
}

/**
 * Finds the exact case-insensitive whole-word span of `phraseText` inside `paragraph`.
 */
export function findPhraseSpanInParagraph(
  paragraph: string,
  phraseText: string
): { start: number; end: number; exactText: string } | null {
  const clean = phraseText.trim().replace(/\s+/g, " ");
  if (!clean) return null;
  const escaped = clean
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  const re = new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, "i");
  const m = re.exec(paragraph);
  if (!m) return null;
  return {
    start: m.index,
    end: m.index + m[0].length,
    exactText: m[0],
  };
}

// --- Zero-AI Discourse Map (logical connectors & paragraph discourse badge) ---

const DISCOURSE_PATTERNS: Array<{ kind: GuideDiscourseKind; terms: string[] }> = [
  {
    kind: "contrast",
    terms: [
      "on the other hand", "by contrast", "in contrast", "on the contrary",
      "nevertheless", "nonetheless", "however", "whereas", "conversely", "instead", "yet",
    ],
  },
  {
    kind: "cause",
    terms: [
      "as a consequence", "as a result", "because of", "due to",
      "consequently", "therefore", "accordingly", "thereby", "hence", "thus",
    ],
  },
  {
    kind: "concession",
    terms: [
      "in spite of", "even though", "even if", "notwithstanding",
      "although", "though", "albeit", "despite",
    ],
  },
  {
    kind: "addition",
    terms: [
      "what is more", "in addition", "not only", "furthermore",
      "moreover", "additionally", "besides",
    ],
  },
  {
    kind: "summary",
    terms: [
      "in conclusion", "in summary", "in particular", "for instance",
      "for example", "in short", "above all", "specifically", "ultimately", "overall",
    ],
  },
];

export function scanDiscourseMarkers(paragraph: string): GuideDiscourseMarker[] {
  if (!paragraph || paragraph.length < 8) return [];
  const hits: GuideDiscourseMarker[] = [];
  for (const group of DISCOURSE_PATTERNS) {
    for (const term of group.terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const re = new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(paragraph)) !== null) {
        // Avoid matching casual mid-clause "yet" or "still" unless preceded by sentence start/comma/semicolon
        if (term === "yet") {
          const before = paragraph.slice(Math.max(0, m.index - 3), m.index);
          if (m.index > 0 && !/(?:^|[.,;:\-—]\s*)$/.test(before)) continue;
        }
        hits.push({
          text: m[0],
          kind: group.kind,
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
  }
  // Longest-first non-overlapping resolution
  hits.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept: GuideDiscourseMarker[] = [];
  for (const h of hits) {
    if (kept.some((k) => h.start < k.end && k.start < h.end)) continue;
    kept.push(h);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function discourseKindLabel(kind: GuideDiscourseKind): string {
  switch (kind) {
    case "contrast":
      return "转折";
    case "cause":
      return "因果";
    case "concession":
      return "让步";
    case "addition":
      return "递进";
    case "summary":
      return "举证/总结";
  }
}

// --- Zero-AI Syntax Radar (rule-based complex sentence detection) ---

const SUBORDINATOR_RE =
  /\b(?:which|that|although|though|whereas|because|while|since|unless|whereby|wherein|whoever|whatever|whether|whose|whom)\b/gi;

function splitParagraphSentences(paragraph: string): string[] {
  return paragraph
    .split(/(?<=[.!?])\s+(?=[A-Z"'“‘(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
}

function buildRuleSegments(sentence: string): GuideStructureSegment[] | undefined {
  // 1. Em-dash parenthetical insertion: "A — B — C"
  const dashMatch = /^(.+?)(\s*[—–]\s*[^—–]{4,140}?\s*[—–]\s*)(.+)$/.exec(sentence);
  if (dashMatch) {
    return [
      { text: dashMatch[1], role: "core" },
      { text: dashMatch[2], role: "modifier" },
      { text: dashMatch[3], role: "core" },
    ];
  }
  // 2. Leading concessive/conditional clause before first comma
  const leadMatch = /^((?:Although|Though|While|Whereas|Because|Since|Unless|Despite|Although|Even though|Not only)[^,]{8,140},\s*)(.+)$/i.exec(sentence);
  if (leadMatch) {
    return [
      { text: leadMatch[1], role: "modifier" },
      { text: leadMatch[2], role: "core" },
    ];
  }
  return undefined;
}

export function detectRuleStructures(paragraph: string): GuideStructureAnnotation[] {
  if (!paragraph || paragraph.length < 40) return [];
  const sentences = splitParagraphSentences(paragraph);
  const out: GuideStructureAnnotation[] = [];

  for (const sent of sentences) {
    if (out.length >= 2) break;
    const words = sent.split(/\s+/).filter(Boolean);
    const segments = buildRuleSegments(sent);

    // 1. Negative / restrictive front inversion
    if (/^(?:Not only|Rarely|Seldom|Little|Never|Hardly|Scarcely|No sooner|Only (?:when|after|by|if|then))\b/i.test(sent)) {
      out.push({
        sentence: sent.slice(0, 500),
        pattern: "否定/限定前置倒装",
        breakdown: "句首出现否定或限定副词短语，主句采用部分倒装（助动词/be 动词置于主语前）以加强语气。",
        source: "rule",
        ...(segments ? { segments } : {}),
      });
      continue;
    }

    // 2. Omitted-if subjunctive inversion
    if (/^(?:Had|Were|Should)\s+[A-Za-z]+\b/.test(sent) && /,/.test(sent)) {
      out.push({
        sentence: sent.slice(0, 500),
        pattern: "省略 if 虚拟倒装",
        breakdown: "句首 Had / Were / Should 提前构成省略 if 的条件虚拟句，读时可先在心里补回 If。",
        source: "rule",
        ...(segments ? { segments } : {}),
      });
      continue;
    }

    // 3. Em-dash parenthetical insertion
    if (/\s[—–][^—–]{4,140}[—–]\s/.test(sent) && words.length >= 16) {
      out.push({
        sentence: sent.slice(0, 500),
        pattern: "破折号插入语",
        breakdown: "双破折号之间为补充说明或限定插入语，阅读时可先跳过插入部分直连前后主干。",
        source: "rule",
        ...(segments ? { segments } : {}),
      });
      continue;
    }

    // 4. Long multi-clause sentence alert
    const subMatches = sent.match(SUBORDINATOR_RE) || [];
    if (words.length >= 28 && subMatches.length >= 2) {
      out.push({
        sentence: sent.slice(0, 500),
        pattern: `长难句（${words.length} 词 · ${subMatches.length} 处从句信号）`,
        breakdown: "句子较长且嵌套多个从句引导词，建议开启上方「意群断句」或点「AI 精讲本段」拆解主干。",
        source: "rule",
        ...(segments ? { segments } : {}),
      });
    }
  }

  return out;
}

// --- Zero-AI Sense-Group Chunking ---

const CHUNK_BREAK_BEFORE_RE =
  /\s+(?=(?:which|that|who|whom|whose|where|when|while|whereas|although|though|because|since|unless|until|before|after|whether|however|therefore|moreover|furthermore|nevertheless|nonetheless|but|yet|and\s+(?:the|a|an|it|they|we|he|she|this|that|there|in|to|for))\b)/gi;

export function chunkSentence(sentence: string): string[] {
  const clean = sentence.trim().replace(/\s+/g, " ");
  if (!clean) return [];
  // First split after punctuation boundaries (, ; : —)
  const punctParts = clean.split(/(?<=[,;:—–])\s+/);
  const chunks: string[] = [];
  for (const part of punctParts) {
    const wordCount = part.split(/\s+/).length;
    if (wordCount <= 7) {
      chunks.push(part.trim());
      continue;
    }
    const subParts = part.split(CHUNK_BREAK_BEFORE_RE).map((s) => s.trim()).filter(Boolean);
    for (const sp of subParts) {
      // Merge ultra-short 1-word fragments back with previous chunk
      if (chunks.length > 0 && sp.split(/\s+/).length <= 2 && chunks[chunks.length - 1].split(/\s+/).length <= 5) {
        chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${sp}`;
      } else {
        chunks.push(sp);
      }
    }
  }
  return chunks.filter(Boolean);
}

export function formatChunkedSentence(sentence: string): string {
  return chunkSentence(sentence).join("  /  ");
}

// --- Zero-AI Vocab Level Threshold Helper (reuses ECDICT metadata) ---

export function isWordAboveVocabLevel(
  tags: string[],
  collinsStars: number,
  oxford3000: boolean,
  level: GuideVocabLevel
): boolean {
  if (level === "off") return false;
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  const isBasic = tagSet.has("zk") || tagSet.has("gk");
  const isHighFreq = collinsStars >= 4;
  switch (level) {
    case "cet4":
      return !isBasic && !isHighFreq && !tagSet.has("cet4") && !oxford3000;
    case "cet6":
      return !isBasic && !isHighFreq && !tagSet.has("cet4") && !tagSet.has("cet6") && !oxford3000;
    case "ielts":
      return (
        !isBasic &&
        !isHighFreq &&
        !tagSet.has("cet4") &&
        !tagSet.has("cet6") &&
        !tagSet.has("ky") &&
        !tagSet.has("ielts") &&
        !oxford3000
      );
    case "gre":
      return tagSet.has("gre") || (!oxford3000 && collinsStars > 0 && collinsStars <= 1 && !tagSet.has("cet4") && !tagSet.has("cet6"));
    case "collins2":
      return !oxford3000 && !isBasic && collinsStars > 0 && collinsStars <= 2;
    default:
      return false;
  }
}

export function guideVocabLevelLabel(level: GuideVocabLevel): string {
  switch (level) {
    case "cet4":
      return "四级以上";
    case "cet6":
      return "六级以上";
    case "ielts":
      return "雅思以上";
    case "gre":
      return "GRE / 罕见词";
    case "collins2":
      return "柯林斯 ≤2 星";
    default:
      return "关闭超纲词";
  }
}

export function guideStyleLabel(style: GuideStyle): string {
  switch (style) {
    case "skim":
      return "速读";
    case "writing":
      return "写作仿写";
    default:
      return "深度精读";
  }
}

/**
 * Validates and normalizes AI-returned `paragraphAnnotations` against actual paragraph texts,
 * dropping hallucinated phrases that do not appear in the paragraph.
 */
export function sanitizeGuideAnnotations(
  raw: unknown,
  paragraphByIndex: Map<number, string>,
  guideStyle?: GuideStyle
): Record<string, ParagraphGuideAnnotation> {
  if (!raw || typeof raw !== "object") return {};
  const result: Record<string, ParagraphGuideAnnotation> = {};
  const validKinds = new Set<GuidePhraseKind>(["phrasal-verb", "idiom", "collocation", "phrase"]);
  const validRoles = new Set(["core", "modifier", "connector"]);

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0) continue;
    const paraText = paragraphByIndex.get(idx);
    if (!paraText || !val || typeof val !== "object") continue;

    const entry = val as Record<string, unknown>;
    const phrases: GuidePhraseAnnotation[] = [];
    if (Array.isArray(entry.phrases)) {
      const seen = new Set<string>();
      for (const p of entry.phrases.slice(0, 8)) {
        if (!p || typeof p !== "object") continue;
        const obj = p as Record<string, unknown>;
        const text = typeof obj.text === "string" ? obj.text.trim() : "";
        const meaning = typeof obj.meaning === "string" ? obj.meaning.trim() : "";
        if (!text || !meaning || !text.includes(" ")) continue;
        const span = findPhraseSpanInParagraph(paraText, text);
        if (!span) continue;
        const dedupeKey = span.exactText.toLowerCase();
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const rawKind = typeof obj.kind === "string" ? obj.kind.trim() : "";
        phrases.push({
          text: span.exactText,
          lemma: typeof obj.lemma === "string" && obj.lemma.trim() ? obj.lemma.trim().toLowerCase() : span.exactText.toLowerCase(),
          meaning: meaning.slice(0, 120),
          kind: validKinds.has(rawKind as GuidePhraseKind) ? (rawKind as GuidePhraseKind) : "phrase",
          source: "ai",
          start: span.start,
          end: span.end,
        });
      }
    }

    const structures: GuideStructureAnnotation[] = [];
    if (Array.isArray(entry.structures)) {
      for (const s of entry.structures.slice(0, 3)) {
        if (!s || typeof s !== "object") continue;
        const obj = s as Record<string, unknown>;
        const sentence = typeof obj.sentence === "string" ? obj.sentence.trim() : "";
        const pattern = typeof obj.pattern === "string" ? obj.pattern.trim() : "";
        const breakdown = typeof obj.breakdown === "string" ? obj.breakdown.trim() : "";
        const skeleton = typeof obj.skeleton === "string" ? obj.skeleton.trim() : "";
        const imitation = typeof obj.imitation === "string" ? obj.imitation.trim() : "";
        if (!sentence || !pattern || !breakdown) continue;

        const segments: GuideStructureSegment[] = [];
        if (Array.isArray(obj.segments)) {
          for (const seg of obj.segments.slice(0, 14)) {
            if (!seg || typeof seg !== "object") continue;
            const segObj = seg as Record<string, unknown>;
            const segText = typeof segObj.text === "string" ? segObj.text : "";
            const segRole = typeof segObj.role === "string" ? segObj.role.trim() : "";
            if (!segText.trim() || !validRoles.has(segRole)) continue;
            segments.push({
              text: segText.slice(0, 240),
              role: segRole as GuideStructureSegment["role"],
            });
          }
        }

        structures.push({
          sentence: sentence.slice(0, 500),
          pattern: pattern.slice(0, 48),
          ...(skeleton ? { skeleton: skeleton.slice(0, 220) } : {}),
          breakdown: breakdown.slice(0, 400),
          source: "ai",
          ...(segments.length >= 2 ? { segments } : {}),
          ...(imitation ? { imitation: imitation.slice(0, 240) } : {}),
        });
      }
    }

    const discourseRole =
      typeof entry.discourseRole === "string" && entry.discourseRole.trim()
        ? entry.discourseRole.trim().slice(0, 24)
        : undefined;
    const subtext =
      typeof entry.subtext === "string" && entry.subtext.trim()
        ? entry.subtext.trim().slice(0, 320)
        : undefined;

    const references: GuideReferenceItem[] = [];
    if (Array.isArray(entry.references)) {
      for (const r of entry.references.slice(0, 4)) {
        if (!r || typeof r !== "object") continue;
        const ro = r as Record<string, unknown>;
        const pronoun = typeof ro.pronoun === "string" ? ro.pronoun.trim() : "";
        const refersTo = typeof ro.refersTo === "string" ? ro.refersTo.trim() : "";
        if (pronoun && refersTo) {
          references.push({ pronoun: pronoun.slice(0, 40), refersTo: refersTo.slice(0, 140) });
        }
      }
    }

    const nuancedWords: GuideNuancedWord[] = [];
    if (Array.isArray(entry.nuancedWords)) {
      for (const nw of entry.nuancedWords.slice(0, 4)) {
        if (!nw || typeof nw !== "object") continue;
        const no = nw as Record<string, unknown>;
        const word = typeof no.word === "string" ? no.word.trim() : "";
        const commonMeaning = typeof no.commonMeaning === "string" ? no.commonMeaning.trim() : "";
        const contextMeaning = typeof no.contextMeaning === "string" ? no.contextMeaning.trim() : "";
        const note = typeof no.note === "string" ? no.note.trim() : "";
        if (!word || !commonMeaning || !contextMeaning) continue;
        if (!findPhraseSpanInParagraph(paraText, word)) continue;
        nuancedWords.push({
          word: word.slice(0, 48),
          commonMeaning: commonMeaning.slice(0, 60),
          contextMeaning: contextMeaning.slice(0, 80),
          ...(note ? { note: note.slice(0, 140) } : {}),
        });
      }
    }

    let quiz: GuideParagraphQuiz | undefined;
    if (entry.quiz && typeof entry.quiz === "object") {
      const qo = entry.quiz as Record<string, unknown>;
      const question = typeof qo.question === "string" ? qo.question.trim() : "";
      const options = Array.isArray(qo.options)
        ? qo.options.filter((o): o is string => typeof o === "string" && Boolean(o.trim())).map((o) => o.trim().slice(0, 120)).slice(0, 4)
        : [];
      const answerIndex = typeof qo.answerIndex === "number" ? Math.floor(qo.answerIndex) : -1;
      const explanation = typeof qo.explanation === "string" ? qo.explanation.trim() : "";
      if (question && options.length >= 2 && answerIndex >= 0 && answerIndex < options.length && explanation) {
        quiz = {
          question: question.slice(0, 200),
          options,
          answerIndex,
          explanation: explanation.slice(0, 280),
        };
      }
    }

    if (
      phrases.length > 0 ||
      structures.length > 0 ||
      discourseRole ||
      subtext ||
      references.length > 0 ||
      nuancedWords.length > 0 ||
      quiz
    ) {
      result[String(idx)] = {
        ...(phrases.length > 0 ? { phrases: resolveNonOverlappingPhrases(phrases) } : {}),
        ...(structures.length > 0 ? { structures } : {}),
        ...(discourseRole ? { discourseRole } : {}),
        ...(subtext ? { subtext } : {}),
        ...(references.length > 0 ? { references } : {}),
        ...(nuancedWords.length > 0 ? { nuancedWords } : {}),
        ...(quiz ? { quiz } : {}),
        ...(guideStyle ? { guideStyle } : {}),
      };
    }
  }

  return result;
}

/**
 * Merges dictionary-scanned phrases (Oxford / built-in) with AI-generated paragraph annotations
 * and deterministic zero-AI rule structures (deduplicating sentences already covered by AI).
 */
export function mergeParagraphGuideAnnotations(
  paragraph: string,
  dictPhrases: GuidePhraseAnnotation[] = [],
  aiAnnotation?: ParagraphGuideAnnotation,
  options?: { includeRuleStructures?: boolean }
): {
  phrases: GuidePhraseAnnotation[];
  structures: GuideStructureAnnotation[];
  discourseMarkers: GuideDiscourseMarker[];
  discourseRole?: string;
  subtext?: string;
  references: GuideReferenceItem[];
  nuancedWords: GuideNuancedWord[];
  quiz?: GuideParagraphQuiz;
} {
  const combined: GuidePhraseAnnotation[] = [];

  for (const p of dictPhrases) {
    if (typeof p.start === "number" && typeof p.end === "number" && p.end > p.start) {
      combined.push(p);
    } else {
      const span = findPhraseSpanInParagraph(paragraph, p.text);
      if (span) combined.push({ ...p, text: span.exactText, start: span.start, end: span.end });
    }
  }

  for (const p of aiAnnotation?.phrases || []) {
    if (typeof p.start === "number" && typeof p.end === "number" && p.end > p.start) {
      combined.push(p);
    } else {
      const span = findPhraseSpanInParagraph(paragraph, p.text);
      if (span) combined.push({ ...p, text: span.exactText, start: span.start, end: span.end });
    }
  }

  const aiStructures = aiAnnotation?.structures || [];
  const structures: GuideStructureAnnotation[] = [...aiStructures];
  if (options?.includeRuleStructures) {
    const ruleStructures = detectRuleStructures(paragraph);
    const aiNormSents = new Set(
      aiStructures.map((s) => s.sentence.trim().toLowerCase().slice(0, 60))
    );
    for (const rs of ruleStructures) {
      const key = rs.sentence.trim().toLowerCase().slice(0, 60);
      if (!aiNormSents.has(key)) {
        structures.push(rs);
      }
    }
  }

  return {
    phrases: resolveNonOverlappingPhrases(combined),
    structures,
    discourseMarkers: scanDiscourseMarkers(paragraph),
    discourseRole: aiAnnotation?.discourseRole,
    subtext: aiAnnotation?.subtext,
    references: aiAnnotation?.references || [],
    nuancedWords: aiAnnotation?.nuancedWords || [],
    quiz: aiAnnotation?.quiz,
  };
}

export function phraseKindLabel(kind?: GuidePhraseKind): string {
  switch (kind) {
    case "phrasal-verb":
      return "短语动词";
    case "idiom":
      return "习语";
    case "collocation":
      return "固定搭配";
    default:
      return "词组";
  }
}
