/**
 * Resilient JSON object extractor for LLM responses.
 * Handles:
 * 1. <think>...</think> / <reasoning>...</reasoning> blocks from reasoning models
 * 2. ```json ... ``` or ``` ... ``` markdown code fences
 * 3. Multiple `{ ... }` blocks where earlier prose contains braces (uses balanced-brace scanning)
 * 4. Trailing commas before `}` or `]` and unescaped control characters inside strings
 */

export function stripReasoningTags(raw: string): string {
  return raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "")
    .replace(/<reasoning\b[^>]*>[\s\S]*?<\/reasoning>/gi, "")
    .trim();
}

function removeTrailingCommas(json: string): string {
  // Remove trailing commas before } or ] outside of string literals
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < json.length; i += 1) {
    const ch = json[i];
    if (inStr) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j += 1;
      if (json[j] === "}" || json[j] === "]") {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function escapeRawNewlinesInStrings(json: string): string {
  let out = "";
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < json.length; i += 1) {
    const ch = json[i];
    if (inStr) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inStr = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

function tryParseObject(candidate: string): Record<string, unknown> | null {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("{")) return null;
  const attempts = [
    trimmed,
    removeTrailingCommas(trimmed),
    removeTrailingCommas(escapeRawNewlinesInStrings(trimmed)),
  ];
  for (const text of attempts) {
    try {
      const val = JSON.parse(text);
      if (val && typeof val === "object" && !Array.isArray(val)) {
        return val as Record<string, unknown>;
      }
    } catch {
      // try next repair pass
    }
  }
  return null;
}

function collectBalancedObjects(text: string): string[] {
  const results: string[] = [];
  let inStr = false;
  let escaped = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          results.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return results;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  const cleaned = stripReasoningTags(raw);

  // 1. Direct parse
  const direct = tryParseObject(cleaned);
  if (direct) return direct;

  // 2. Markdown code fences (prefer last json fence if multiple)
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  const fencedCandidates: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1]) fencedCandidates.push(match[1].trim());
  }
  for (let i = fencedCandidates.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseObject(fencedCandidates[i]);
    if (parsed) return parsed;
  }

  // 3. Balanced top-level `{ ... }` objects (pick largest valid one)
  const balanced = collectBalancedObjects(cleaned).sort((a, b) => b.length - a.length);
  for (const cand of balanced) {
    const parsed = tryParseObject(cand);
    if (parsed) return parsed;
  }

  // 4. Legacy fallback: outermost `{` .. `}`
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return tryParseObject(cleaned.slice(start, end + 1));
  }

  return null;
}
