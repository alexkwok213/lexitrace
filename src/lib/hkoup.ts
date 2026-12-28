import path from "node:path";
import { MDD, MDX } from "js-mdict";
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";
import type { LocalDictResult } from "./local-dictionary";

type Example = { en: string; zh: string; audio: string[] };
type Sense = { en: string; zh: string; label: string; examples: Example[] };
export interface OxfordEntry {
  word: string;
  editions: string[];
  edition: string;
  audio: string[];
  images: string[];
  senses: Sense[];
  more: boolean;
  brPhonetic?: string;
  amPhonetic?: string;
  posSummary?: string;
  relatedHeadword?: { word: string; editions: string[] };
}

const INITIAL_SENSE_LIMIT = 4;

function formatIpa(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").replace(/^\/+|\/+$/g, "").trim();
  return cleaned ? `/${cleaned}/` : "";
}

export function buildLookupCandidateList(word: string, extra: string[] = []): string[] {
  const trimmed = word.trim();
  const normalized = trimmed.replace(/[’]/g, "'");
  // Trim only surrounding whitespace & enclosing quotes/brackets/clause punctuation,
  // preserving digits, +, /, and abbreviation dots (e.g. "3D", "C++", "a.m.", "24/7").
  const stripped = normalized.replace(
    /^[\s"'“”‘’()[\]{},;:!?]+|[\s"'“”‘’()[\]{},;:!?]+$/g,
    ""
  );
  const hasDigitOrSymbol = /[0-9+/]/.test(stripped);
  // Strip English possessives ("team's" -> "team", "founders'" -> "founders")
  const basePossessive = stripped.replace(/'s$/i, "").replace(/s'$/i, "s");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [
    trimmed,
    normalized,
    stripped,
    basePossessive,
    basePossessive.toLowerCase(),
    ...extra,
  ]) {
    const v = (item || "").trim();
    if (!v) continue;
    // Never degrade a multi-char digit/symbol headword (e.g. "3D", "C++") into a bare single letter.
    if (hasDigitOrSymbol && stripped.length >= 2 && v.length === 1 && /[A-Za-z]/.test(v)) {
      continue;
    }
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

export function mergeOxfordWithBuiltin(
  word: string,
  oxford: OxfordEntry,
  builtin: LocalDictResult | null
): LocalDictResult {
  const oxfordZh = oxford.senses.map(s => s.zh).filter(Boolean);
  return {
    senses: [],
    rawText: "",
    ...(builtin || {}),
    found: true,
    word,
    matchedWord: oxford.word,
    source: "hkoup",
    sourceLabel: "牛津英汉双解",
    chineseMeanings: oxfordZh.length > 0 ? oxfordZh : (builtin?.chineseMeanings || []),
    brPhonetic: oxford.brPhonetic || builtin?.brPhonetic,
    amPhonetic: oxford.amPhonetic || builtin?.amPhonetic,
    posSummary: oxford.posSummary || builtin?.posSummary,
    oxford,
  };
}

export function canReadHkoup(userId?: string, ownerId?: string) {
  return Boolean(ownerId && userId === ownerId);
}

const stem = () => path.join(process.env.HKOUP_DIR!, "HKOUP-TAB");
let dictionary: MDX | undefined;
let media: MDD | undefined;
let illustrations: MDD | undefined;

export function mediaType(key: string) {
  if (!key || key.length > 256 || /[:\\\x00-\x1f]/.test(key) || key.split("/").some(part => !part || part.startsWith("."))) return null;
  if (/^audio\/[^/]+\.mp3$/i.test(key)) return "audio/mpeg";
  if (/\.jpe?g$/i.test(key)) return "image/jpeg";
  if (/\.png$/i.test(key)) return "image/png";
  return null;
}

export function readMedia(key: string) {
  const type = mediaType(key);
  if (!type) return null;
  media ??= new MDD(stem() + ".1.mdd");
  let data = media.locate(key).definition;
  if (!data && type.startsWith("image/")) {
    illustrations ??= new MDD(stem() + ".2.mdd");
    data = illustrations.locate(key).definition;
  }
  return data ? Buffer.from(data, "base64") : null;
}

const attr = (el: Tree.Element, name: string) => el.attrs.find(a => a.name === name)?.value || "";
const has = (el: Tree.Element, name: string) => attr(el, "class").split(" ").includes(name);
const hidden = (el: Tree.Element) => ["script", "style", "link"].includes(el.tagName) || has(el, "ebln-vb");

function plain(node: Tree.Node, skip = ""): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (!("childNodes" in node)) return "";
  if ("tagName" in node && (hidden(node) || (skip && has(node, skip)) || attr(node, "href").startsWith("sound://"))) return "";
  return node.childNodes.map(child => plain(child, skip)).join("");
}

function elements(node: Tree.ParentNode, visit: (el: Tree.Element) => void | false) {
  for (const child of node.childNodes) {
    if (!("tagName" in child) || hidden(child)) continue;
    if (visit(child) !== false) elements(child, visit);
  }
}

function sound(el: Tree.Element) {
  const key = attr(el, "href").match(/^sound:\/\/(.+)$/i)?.[1];
  return key && mediaType(key) === "audio/mpeg" ? key : "";
}

function bilingual(el: Tree.Element): Example {
  let en = "", zh = "";
  const audio: string[] = [];
  elements(el, child => {
    if (has(child, "t-eng")) en ||= plain(child);
    if (has(child, "t-chn")) zh ||= plain(child);
    const key = sound(child);
    if (key) audio.push(key);
  });
  return { en: (en || plain(el, "t-chn")).replace(/\s+/g, " ").trim(), zh: zh.trim(), audio };
}

// Extract text and MDD keys only. No dictionary markup or scripts cross the API.
export function parseEdition(html: string, edition = "", word = "") {
  const root = parseFragment(html);
  const images = new Set<string>();
  const audio: string[] = [];
  const senses: Sense[] = [];
  const posTags = new Set<string>();
  const entryHeads = new Set<string>();
  let label = "", reference = "", entryHeadPrefix = "";
  let brPhonetic = "", amPhonetic = "";
  const normWord = word.replace(/[··]/g, "").replace(/’/g, "'").trim().toLowerCase();
  elements(root, el => {
    // Some merged records include contractions alongside plain words (ill and I’ll),
    // or bundle a base headword inside an inflected entry (e.g. "ship" inside "shipping").
    if (word && has(el, "entry")) {
      label = "";
      entryHeadPrefix = "";
      const heading = el.childNodes.find(
        child => "tagName" in child && (has(child, "t-h-g") || has(child, "t-hposbk"))
      );
      if (heading && "childNodes" in heading) {
        let rawHead = "";
        elements(heading, child => {
          if (has(child, "t-h")) rawHead ||= plain(child).trim();
        });
        const cleanHead = rawHead.replace(/[··ˈˌ]/g, "").replace(/’/g, "'").trim();
        const headLower = cleanHead.toLowerCase();
        if (headLower && headLower !== normWord && headLower.replace(/'/g, "") === normWord.replace(/'/g, "")) {
          return false;
        }
        // Record valid full headwords (skipping partial OALD8 syllable splits ending in ·)
        if (cleanHead && !rawHead.endsWith("·") && /[A-Za-z]/.test(cleanHead)) {
          entryHeads.add(cleanHead);
          if (headLower !== normWord) {
            entryHeadPrefix = cleanHead;
          }
        }
      }
    }
    if (!senses.length && (!brPhonetic || !amPhonetic) && has(el, "t-pron-g-blk")) {
      const pron = { region: "" as "br" | "am" | "", phon: "" };
      elements(el, child => {
        if (has(child, "t-brelabel") || has(child, "t-audio-gb")) pron.region ||= "br";
        if (has(child, "t-namelabel") || has(child, "t-audio-us")) pron.region ||= "am";
        const sKey = sound(child);
        if (sKey) {
          if (/_(gb|br)_/.test(sKey)) pron.region ||= "br";
          else if (/_us_/.test(sKey)) pron.region ||= "am";
        }
        if (has(child, "t-phon")) pron.phon ||= plain(child);
      });
      const ipa = formatIpa(pron.phon);
      if (ipa) {
        if (pron.region === "br" && !brPhonetic) brPhonetic = ipa;
        else if (pron.region === "am" && !amPhonetic) amPhonetic = ipa;
        else if (!pron.region) {
          if (edition === "OAD" && !amPhonetic) amPhonetic = ipa;
          else if (!brPhonetic) brPhonetic = ipa;
          else if (!amPhonetic) amPhonetic = ipa;
        }
      }
    }
    if (!senses.length && !brPhonetic && !amPhonetic && has(el, "t-phon")) {
      const ipa = formatIpa(plain(el));
      if (ipa) {
        if (edition === "OAD") amPhonetic = ipa;
        else brPhonetic = ipa;
      }
    }
    if (has(el, "t-xh")) reference ||= plain(el).trim();
    if (el.tagName === "img") {
      const key = attr(el, "src").replace(/\\/g, "/").replace(/^\//, "");
      if (!key.startsWith("hkoup-thumb-") && mediaType(key)?.startsWith("image/")) images.add(key);
    }
    const key = sound(el);
    if (key && /_(gb|us)_/.test(key) && !senses.length && audio.length < 2 && !audio.includes(key)) audio.push(key);
    if (has(el, "t-pos") || has(el, "t-p")) {
      const posText = plain(el).trim();
      if (posText && /[A-Za-z]/.test(posText)) {
        label = entryHeadPrefix ? `${entryHeadPrefix} · ${posText}` : posText;
        posTags.add(posText);
      }
    } else if (["t-id", "t-idm", "t-pv", "t-idh", "t-sl-g-head"].some(name => has(el, name))) {
      label = plain(el).trim();
    }
    if (has(el, "t-def") || has(el, "t-d") || has(el, "t-ud") || (edition === "OCD" && has(el, "t-cl"))) {
      const { en, zh } = bilingual(el);
      if (en || zh) senses.push({ en, zh, label, examples: [] });
    } else if (has(el, "t-x") && senses.length) {
      const example = bilingual(el);
      if (example.en) senses.at(-1)!.examples.push(example);
    }
  });
  if (!senses.length && reference) senses.push({ en: "", zh: "参见 " + reference, label: "", examples: [] });
  const posSummary = [...posTags].slice(0, 3).join(" · ") || undefined;
  return {
    audio,
    images: [...images],
    senses,
    entryHeads: [...entryHeads],
    brPhonetic: brPhonetic || undefined,
    amPhonetic: amPhonetic || undefined,
    posSummary,
  };
}

// The pack joins several books and sometimes shares one section across editions.
function sections(html: string) {
  const books = new Map<string, string>();
  const appendBook = (key: string, part: string) => {
    const prev = books.get(key);
    books.set(key, prev ? `${prev}\n${part}` : part);
  };
  const cssName = (chunk: string) => {
    const css = chunk.match(/href="(oalecd\d+|oad|obedec|colloc|oid|olect|opvd)\.css"/)?.[1];
    const names: Record<string, string> = { obedec: "OBED", colloc: "OCD", olect: "OLT" };
    return css ? names[css] || css.replace("oalecd", "oald").toUpperCase() : "";
  };
  // Match all ebln-cnt containers regardless of attribute order (id may precede data-tab)
  const tabs = [...html.matchAll(/<div\b[^>]*class="[^"]*\bebln-cnt\b[^"]*"[^>]*>/g)];
  if (!tabs.length) {
    const fallback = cssName(html);
    if (fallback) appendBook(fallback, html);
    return books;
  }
  tabs.forEach((tab, i) => {
    const body = html.slice(tab.index + tab[0].length, tabs[i + 1]?.index);
    const tabName = tab[0].match(/\bdata-tab="([A-Z0-9]+)"/)?.[1] || cssName(body);
    if (!tabName) return;
    const editions = [...body.matchAll(/<div\b[^>]*class="[^"]*\bebln-ed\b[^"]*"[^>]*>/g)];
    if (!editions.length) {
      appendBook(tabName, body);
      return;
    }
    editions.forEach((ed, j) => {
      const edNums = ed[0].match(/\bdata-ed="([\d ]+)"/)?.[1];
      if (!edNums) return;
      const part = body.slice(ed.index + ed[0].length, editions[j + 1]?.index);
      for (const number of edNums.split(" ")) {
        if (number) appendBook(tabName + number, part);
      }
    });
  });
  return books;
}

export function lookupHkoup(
  candidates: string[],
  edition?: string,
  options?: { full?: boolean }
): OxfordEntry | null {
  dictionary ??= new MDX(stem() + ".mdx");
  const full = Boolean(edition || options?.full);
  const queue = new Set(candidates);
  let resolvedViaFuzzy = false;

  const extractRedirects = (def: string): string[] => {
    const links: string[] = [];
    const trimmed = def.trim();
    // 1. Standard MDict @@@LINK= redirect
    const atLink = trimmed.match(/^@@@LINK=([^\r\n]+)/i)?.[1]?.trim();
    if (atLink) links.push(atLink);
    // 2. HKOUP excerpt redirect
    const excerpt = def.match(/class="hk-excerpt-redirect"[^]*?href="entry:\/\/([^"#]+)/)?.[1];
    if (excerpt) links.push(decodeURIComponent(excerpt));
    // 3. HKOUP "See:" phrasal verb / idiom disambiguation list
    const seeIdx = def.indexOf('class="hk-see-also"');
    if (seeIdx >= 0) {
      const seeBlock = def.slice(seeIdx, seeIdx + 1600);
      for (const m of seeBlock.matchAll(/href="entry:\/\/([^"#]+)/g)) {
        links.push(decodeURIComponent(m[1]));
        if (links.length >= 6) break;
      }
    }
    return links;
  };

  const resolveEntry = (dict: MDX, candidate: string) => {
    const direct = dict.lookup(candidate);
    if (direct.definition) return direct;
    // Match solid compounds against hyphenated/spaced/mixed-case Oxford headwords
    // (e.g. "startup"->"start-up", "adhoc"->"ad hoc", "wifi"->"Wi-Fi", "ebook"->"e-book", "3D"->"3-D")
    if (!resolvedViaFuzzy && /^[A-Za-z0-9]{2,32}$/.test(candidate)) {
      const norm = candidate.toLowerCase();
      // Fast direct splits at early positions (handles "e-book", "e-commerce", "3-D", "ad hoc", "Wi-Fi", "X-ray")
      const directSplits: string[] = [];
      for (const pos of [1, 2, 3]) {
        if (pos < candidate.length) {
          const left = candidate.slice(0, pos);
          const right = candidate.slice(pos);
          const capRight = right[0].toUpperCase() + right.slice(1);
          const capLeft = left[0].toUpperCase() + left.slice(1);
          directSplits.push(`${left}-${right}`, `${left} ${right}`);
          directSplits.push(`${capLeft}-${right}`, `${capLeft}-${capRight}`);
        }
      }
      for (const sp of directSplits) {
        const hit = dict.lookup(sp);
        if (hit.definition) {
          resolvedViaFuzzy = true;
          return hit;
        }
      }
      // Prefix search (case-normalized) for longer compounds like "startup" -> "start-up"
      if (candidate.length >= 4) {
        const seed = candidate.slice(0, Math.min(4, Math.max(2, candidate.length - 2)));
        const hits = dict
          .prefix(seed)
          .map((h) => h.keyText)
          .filter((k) => {
            const kn = k.toLowerCase();
            return kn !== norm && kn.replace(/[\s-]/g, "") === norm && /[\s-]/.test(kn);
          })
          .sort((a, b) => (a.includes("-") ? 0 : 1) - (b.includes("-") ? 0 : 1));
        if (hits.length > 0) {
          resolvedViaFuzzy = true;
          return dict.lookup(hits[0]);
        }
      }
    }
    return direct;
  };

  for (const candidate of queue) {
    if (!candidate || candidate.length > 96) continue;
    const { keyText, definition } = resolveEntry(dictionary, candidate);
    if (!definition) continue;
    const redirects = extractRedirects(definition);
    for (const r of redirects) {
      if (r && queue.size < 18) queue.add(r);
    }
    if (definition.trim().startsWith("@@@LINK=")) continue;
    const books = sections(definition);
    const isMultiWordKey = /[\s-]/.test(keyText.trim());
    const orderedBookEntries = !edition && isMultiWordKey
      ? [...books.entries()].sort(([a], [b]) => {
          const priority = ["OPVD", "OID", "OALD10", "OALD9", "OALD8", "OAD", "OCD", "OBED"];
          const ia = priority.findIndex((p) => a.startsWith(p));
          const ib = priority.findIndex((p) => b.startsWith(p));
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        })
      : [...books.entries()];
    let foundAnySense = false;
    for (const [name, html] of orderedBookEntries) {
      if (edition && name !== edition) continue;
      const { audio, images, senses, entryHeads, brPhonetic, amPhonetic, posSummary } = parseEdition(html, name, keyText);
      // A newer edition can omit a plate that is present in a companion volume.
      if (!images.length && name.startsWith("OALD")) {
        for (const match of definition.matchAll(/<img [^>]*?src="([^"]+)"/g)) {
          const key = match[1].replace(/\\/g, "/").replace(/^\//, "");
          if (!key.startsWith("hkoup-thumb-") && mediaType(key)?.startsWith("image/") && !images.includes(key)) images.push(key);
        }
      }
      if (!senses.length && !images.length) continue;
      foundAnySense = true;

      const normMatched = keyText.toLowerCase().replace(/[\s-]/g, "");
      const lookupDirect = (target: string): { keyText: string; definition: string } | null => {
        let rel = dictionary!.lookup(target);
        if (rel.definition?.trim().startsWith("@@@LINK=")) {
          const linkTarget = rel.definition.trim().match(/^@@@LINK=([^\r\n]+)/i)?.[1]?.trim();
          if (linkTarget) rel = dictionary!.lookup(linkTarget);
        }
        if (!rel.definition || rel.definition.trim().startsWith("@@@LINK=")) return null;
        return { keyText: rel.keyText, definition: rel.definition };
      };

      // Pure inflection shell (e.g. "coding" -> only embeds "code", "start-ups" -> only embeds "start-up"):
      // if the real base headword has MORE Oxford books, jump directly to it so users get all volumes (OCD/OBED/OLT/OPVD).
      // NEVER redirect multi-word phrases (e.g. "up front" -> "front") away from their exact phrase/idiom entry.
      if (!edition && !isMultiWordKey && entryHeads.length > 0) {
        const hasOwnHead = entryHeads.some(
          (h) => h.toLowerCase().replace(/[\s-]/g, "") === normMatched
        );
        if (!hasOwnHead) {
          const primaryHead = entryHeads[0];
          const baseEntry = lookupDirect(primaryHead);
          if (baseEntry) {
            const baseBooks = sections(baseEntry.definition);
            if (baseBooks.size > books.size) {
              return lookupHkoup([baseEntry.keyText], undefined, options);
            }
          }
        }
      }

      // For genuine inflected headwords that ALSO have a richer base lemma (e.g. "shipping" -> "ship"),
      // attach the highest-value related headword so the UI offers a 1-click switcher.
      let relatedHeadword: OxfordEntry["relatedHeadword"];
      if (!edition) {
        const currentBookSet = new Set(books.keys());
        const embeddedSet = new Set(entryHeads.map((h) => h.toLowerCase()));
        const seenRel = new Set<string>();
        let bestScore = -1;
        for (const other of [...entryHeads, ...candidates]) {
          const normOther = (other || "").trim().toLowerCase().replace(/[\s-]/g, "");
          if (!normOther || normOther === normMatched || seenRel.has(normOther)) continue;
          seenRel.add(normOther);
          const rel = lookupDirect(other);
          if (!rel) continue;
          const normRel = rel.keyText.toLowerCase().replace(/[\s-]/g, "");
          if (!normRel || normRel === normMatched) continue;
          const relBooks = sections(rel.definition);
          if (relBooks.size === 0) continue;
          const relEditions = [...relBooks.keys()];
          const extraBooks = relEditions.filter((ed) => !currentBookSet.has(ed)).length;
          const isEmbedded = embeddedSet.has(rel.keyText.toLowerCase());
          const qualifies =
            extraBooks > 0 || (isEmbedded && rel.keyText.length < keyText.length && relEditions.length >= 2);
          if (!qualifies) continue;
          const score = extraBooks * 100 + (isEmbedded ? 50 : 0) + relEditions.length;
          if (score > bestScore) {
            bestScore = score;
            relatedHeadword = { word: rel.keyText, editions: relEditions };
          }
        }
      }

      const more = !full && (senses.length > INITIAL_SENSE_LIMIT || senses.some(s => s.examples.length > 1) || images.length > 1);
      return {
        word: keyText,
        editions: [...books.keys()],
        edition: name,
        audio,
        more,
        brPhonetic,
        amPhonetic,
        posSummary,
        relatedHeadword,
        images: full ? images : images.slice(0, 1),
        senses: full ? senses : senses.slice(0, INITIAL_SENSE_LIMIT).map(s => ({ ...s, examples: s.examples.slice(0, 1) })),
      };
    }
    // Derivative snippets (e.g. "scalability" -> OBED Derivatives -> "scalable") carry no inline t-def; follow jump link
    if (!foundAnySense && queue.size < 18) {
      const jump = definition.match(/class="hk-src-jump"[^>]*?href="entry:\/\/([^"#]+)/)?.[1];
      if (jump) queue.add(decodeURIComponent(jump));
    }
  }
  return null;
}

export interface HkoupPhraseBrief {
  headword: string;
  meaning: string;
  kind: "phrasal-verb" | "idiom" | "collocation" | "phrase";
  edition: string;
}

const phraseBriefCache = new Map<string, HkoupPhraseBrief | null>();
const PHRASE_CACHE_LIMIT = 5000;

/**
 * Lightweight cached lookup for multi-word phrases, phrasal verbs (OPVD), and idioms (OID)
 * in HKOUP-TAB.mdx. Only matches genuine multi-word Oxford headwords.
 */
export function lookupHkoupPhraseBrief(candidates: string[]): HkoupPhraseBrief | null {
  if (!process.env.HKOUP_DIR) return null;
  dictionary ??= new MDX(stem() + ".mdx");

  for (const raw of candidates) {
    const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (!key || !key.includes(" ") || key.length > 72) continue;

    if (phraseBriefCache.has(key)) {
      const cached = phraseBriefCache.get(key);
      if (cached) return cached;
      continue;
    }

    let hit: HkoupPhraseBrief | null = null;
    try {
      let rec = dictionary.lookup(key);
      if (rec.definition?.trim().startsWith("@@@LINK=")) {
        const target = rec.definition.trim().match(/^@@@LINK=([^\r\n]+)/i)?.[1]?.trim();
        if (target && /[\s-]/.test(target)) {
          rec = dictionary.lookup(target);
        }
      }
      if (
        rec.definition &&
        !rec.definition.trim().startsWith("@@@LINK=") &&
        /[\s-]/.test(rec.keyText)
      ) {
        const books = sections(rec.definition);
        // Prefer OPVD (phrasal verbs) -> OID (idioms) -> OALD -> OAD -> OCD -> others
        const priority = ["OPVD", "OID", "OALD10", "OALD9", "OALD8", "OAD", "OCD", "OBED"];
        const orderedBooks = [...books.entries()].sort(([a], [b]) => {
          const ia = priority.findIndex((p) => a.startsWith(p));
          const ib = priority.findIndex((p) => b.startsWith(p));
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        });

        for (const [edName, html] of orderedBooks) {
          const parsed = parseEdition(html, edName, rec.keyText);
          const firstSense = parsed.senses.find((s) => s.zh || s.en);
          if (!firstSense) continue;
          const meaning = (firstSense.zh || firstSense.en || "").replace(/\s+/g, " ").trim().slice(0, 90);
          if (!meaning || meaning.startsWith("参见 ")) continue;
          const kind: HkoupPhraseBrief["kind"] = edName.startsWith("OPVD")
            ? "phrasal-verb"
            : edName.startsWith("OID")
            ? "idiom"
            : edName.startsWith("OCD")
            ? "collocation"
            : "phrase";
          hit = {
            headword: rec.keyText,
            meaning,
            kind,
            edition: edName,
          };
          break;
        }
      }
    } catch {
      hit = null;
    }

    if (phraseBriefCache.size >= PHRASE_CACHE_LIMIT) {
      phraseBriefCache.clear();
    }
    phraseBriefCache.set(key, hit);
    if (hit) return hit;
  }

  return null;
}
