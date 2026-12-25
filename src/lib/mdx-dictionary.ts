import fs from "fs";
import path from "path";
import { MDX } from "js-mdict";

export interface MdxEntryResult {
  dictId: string;
  dictName: string;
  matchedWord: string;
  html: string;
  css?: string;
}

interface LoadedMdxDict {
  dictId: string;
  dictName: string;
  filePath: string;
  mtimeMs: number;
  mdx: MDX;
  css: string;
}

const MDX_ROOT_DIR = path.join(process.cwd(), "dictionaries", "mdx");
const dictCache = new Map<string, LoadedMdxDict>();

function discoverMdxFiles(dir: string, depth = 0): string[] {
  if (!fs.existsSync(dir) || depth > 2) return [];
  const results: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverMdxFiles(full, depth + 1));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".mdx")) {
      results.push(full);
    }
  }
  return results.sort();
}

function loadCompanionCss(mdxPath: string): string {
  const dir = path.dirname(mdxPath);
  const baseName = path.basename(mdxPath, path.extname(mdxPath)).toLowerCase();
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".css"))
      .sort((a, b) => {
        const aExact = a.toLowerCase().startsWith(baseName) ? 0 : 1;
        const bExact = b.toLowerCase().startsWith(baseName) ? 0 : 1;
        return aExact - bExact || a.localeCompare(b);
      });
    return files
      .slice(0, 3)
      .map((f) => {
        try {
          return fs.readFileSync(path.join(dir, f), "utf-8");
        } catch {
          return "";
        }
      })
      .filter(Boolean)
      .join("\n");
  } catch {
    return "";
  }
}

function getLoadedMdxDicts(): LoadedMdxDict[] {
  const files = discoverMdxFiles(MDX_ROOT_DIR);
  const activeSet = new Set(files);

  // Evict removed files from cache
  for (const cachedPath of dictCache.keys()) {
    if (!activeSet.has(cachedPath)) {
      dictCache.delete(cachedPath);
    }
  }

  const loaded: LoadedMdxDict[] = [];
  for (const filePath of files) {
    try {
      const stat = fs.statSync(filePath);
      const existing = dictCache.get(filePath);
      if (existing && existing.mtimeMs === stat.mtimeMs) {
        loaded.push(existing);
        continue;
      }
      const mdx = new MDX(filePath);
      const baseName = path.basename(filePath, path.extname(filePath));
      const css = loadCompanionCss(filePath);
      const item: LoadedMdxDict = {
        dictId: Buffer.from(filePath).toString("base64url").slice(0, 16),
        dictName: baseName,
        filePath,
        mtimeMs: stat.mtimeMs,
        mdx,
        css,
      };
      dictCache.set(filePath, item);
      loaded.push(item);
    } catch (err) {
      console.warn(`[mdx-dictionary] Failed to load ${filePath}:`, err);
    }
  }
  return loaded;
}

function sanitizeMdxHtml(raw: string): string {
  return raw
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/href\s*=\s*["']entry:\/\/([^"']+)["']/gi, 'href="#entry-$1"')
    .replace(/href\s*=\s*["']sound:\/\/[^"']+["']/gi, 'href="#"')
    .trim();
}

function lookupSingleMdx(
  dict: LoadedMdxDict,
  candidates: string[]
): MdxEntryResult | null {
  const resolveWord = (word: string, depth = 0): { matchedWord: string; html: string } | null => {
    if (depth > 3 || !word) return null;
    try {
      const res = dict.mdx.lookup(word);
      const def = res?.definition?.trim();
      if (!def) return null;

      // Follow @@@LINK= redirects commonly used in MDX dictionaries
      const linkMatch = def.match(/^@@@LINK=(.+)$/im);
      if (linkMatch) {
        const target = linkMatch[1].trim();
        if (target && target.toLowerCase() !== word.toLowerCase()) {
          return resolveWord(target, depth + 1);
        }
      }

      const cleaned = sanitizeMdxHtml(def);
      if (!cleaned) return null;
      return {
        matchedWord: res.keyText || word,
        html: cleaned,
      };
    } catch {
      return null;
    }
  };

  for (const cand of candidates) {
    const trimmed = cand.trim();
    if (!trimmed) continue;
    const hit = resolveWord(trimmed) || resolveWord(trimmed.toLowerCase());
    if (hit) {
      return {
        dictId: dict.dictId,
        dictName: dict.dictName,
        matchedWord: hit.matchedWord,
        html: hit.html,
        css: dict.css || undefined,
      };
    }
  }
  return null;
}

export function listInstalledMdxDicts(): string[] {
  return getLoadedMdxDicts().map((d) => d.dictName);
}

export function lookupMdxDictionaries(candidates: string[]): {
  entries: MdxEntryResult[];
  installedDicts: string[];
} {
  const dicts = getLoadedMdxDicts();
  const entries: MdxEntryResult[] = [];
  for (const dict of dicts) {
    const hit = lookupSingleMdx(dict, candidates);
    if (hit) entries.push(hit);
  }
  return {
    entries,
    installedDicts: dicts.map((d) => d.dictName),
  };
}
