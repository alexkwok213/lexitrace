import type { TableData } from "./types";
export const IMAGE_BLOCK_PREFIX = "[图片]\n";
export const CODE_BLOCK_PREFIX = "[代码块]\n";
export const TABLE_BLOCK_PREFIX = "[表格]\n";


export function formatTablePlaceholder(table: TableData): string {
  const cleanCell = (s: string) => (s || "").replace(/\s+/g, " ").trim();
  const headers = (table.headers || []).map(cleanCell);
  const lines = [`${TABLE_BLOCK_PREFIX}${headers.join(" | ")}`];
  for (const row of (table.rows || []).slice(0, 30)) {
    lines.push(row.map(cleanCell).join(" | "));
  }
  return lines.join("\n");
}

export function isTableParagraph(para: string): boolean {
  return para.startsWith(TABLE_BLOCK_PREFIX);
}

export interface ParsedImageBlock {
  url: string;
  alt: string;
}

export function isSafeImageSource(url: string, maxLength = 8_000_000): boolean {
  const trimmed = (url || "").trim();
  if (!trimmed || trimmed.length > maxLength) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^\/api\/assets\//.test(trimmed)) return true;
  return /^data:image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(trimmed);
}

const IMAGE_FILENAME_RE =
  /^[^\\/\s]{1,180}\.(?:jpe?g|png|gif|webp|avif|svg|bmp|tiff?)(?:[?#]\S*)?$/i;

const GENERIC_IMAGE_ALT_RE =
  /^(?:image|img|photo|picture|pic|thumbnail|thumb|cover|banner|hero|avatar|icon|logo|graphic|illustration|figure|fig\.?|untitled|插图|图片|文章插图|配图|封面|缩略图)$/i;

export function sanitizeImageCaption(alt: string, url = ""): string {
  const cleanAlt = (alt || "").replace(/\s+/g, " ").trim();
  if (!cleanAlt) return "";
  if (/^(?:https?:\/\/|www\.|data:image\/|\/api\/assets\/)/i.test(cleanAlt)) return "";
  if (IMAGE_FILENAME_RE.test(cleanAlt)) return "";
  if (GENERIC_IMAGE_ALT_RE.test(cleanAlt)) return "";
  const cleanUrl = (url || "").trim();
  if (cleanUrl) {
    if (cleanAlt === cleanUrl) return "";
    // Drop captions that are just a raw path or truncated portion of the image URL.
    if (/[/.]/.test(cleanAlt) && cleanUrl.toLowerCase().includes(cleanAlt.toLowerCase())) {
      return "";
    }
    try {
      const parsed = new URL(cleanUrl);
      const lastSegment = decodeURIComponent(parsed.pathname.split("/").pop() || "").trim();
      const stem = lastSegment.replace(/\.[^.]+$/, "");
      if (lastSegment && cleanAlt.toLowerCase() === lastSegment.toLowerCase()) return "";
      if (stem && stem.length >= 6 && /[_-]/.test(stem) && cleanAlt.toLowerCase() === stem.toLowerCase()) {
        return "";
      }
    } catch {
      /* ignore relative or data URLs */
    }
  }
  return cleanAlt;
}

export function formatImageParagraph(url: string, alt = ""): string {
  const cleanUrl = url.trim().replace(/\r?\n/g, "");
  const cleanAlt = sanitizeImageCaption(alt, cleanUrl);
  return cleanAlt ? `${IMAGE_BLOCK_PREFIX}${cleanUrl}\n${cleanAlt}` : `${IMAGE_BLOCK_PREFIX}${cleanUrl}`;
}

export function parseImageParagraph(para: string): ParsedImageBlock | null {
  if (!para.startsWith(IMAGE_BLOCK_PREFIX)) return null;
  const rest = para.slice(IMAGE_BLOCK_PREFIX.length);
  const newlineIdx = rest.indexOf("\n");
  const url = (newlineIdx === -1 ? rest : rest.slice(0, newlineIdx)).trim();
  const alt = newlineIdx === -1 ? "" : rest.slice(newlineIdx + 1).trim();
  if (!url || !isSafeImageSource(url)) return null;
  return { url, alt };
}

export function isImageParagraph(para: string): boolean {
  return para.startsWith(IMAGE_BLOCK_PREFIX);
}

export function isNonTextParagraph(para: string): boolean {
  return (
    para.startsWith(CODE_BLOCK_PREFIX) ||
    para.startsWith(IMAGE_BLOCK_PREFIX) ||
    para.startsWith(TABLE_BLOCK_PREFIX)
  );
}
