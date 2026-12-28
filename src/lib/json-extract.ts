/**
 * Resilient JSON object extractor for LLM responses.
 * Handles:
 * 1. <think>...</think> / <reasoning>...</reasoning> blocks from reasoning models
 * 2. ```json ... ``` or ``` ... ``` markdown code fences (including unclosed truncated fences)
 * 3. Multiple `{ ... }` blocks where earlier prose contains braces (uses balanced-brace scanning)
 * 4. Trailing commas before `}` or `]`, unescaped control characters, and unescaped inner quotes
 * 5. Truncated JSON objects cut off at max_tokens (salvages completed fields)
 */

export function stripReasoningTags(raw: string): string {
  return raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "")
    .replace(/<reasoning\b[^>]*>[\s\S]*?<\/reasoning>/gi, "")
    .replace(/<think\b[^>]*>[\s\S]*$/gi, "")
    .trim();
}

function removeTrailingCommas(json: string): string {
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

/**
 * Repairs unescaped ASCII double quotes inside JSON string values, e.g.:
 *   {"subtext": "作者用"上下文工程"替代旧词"}
 * Heuristic: while inside a string, a `"` only closes the string if the next non-whitespace
 * character is a structural JSON delimiter (`,`, `}`, `]`, `:`) or EOF.
 */
function repairUnescapedInnerQuotes(json: string): string {
  let out = "";
  let inStr = false;
  let escaped = false;

  for (let i = 0; i < json.length; i += 1) {
    const ch = json[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j += 1;
      const next = json[j];
      const isClosing =
        next === undefined ||
        next === "," ||
        next === "}" ||
        next === "]" ||
        next === ":";
      if (isClosing) {
        inStr = false;
        out += '"';
      } else {
        out += '\\"';
      }
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Attempts to salvage a truncated JSON object by closing any open string/array/object
 * after trimming an incomplete trailing property or value.
 */
function repairTruncatedJson(json: string): string | null {
  const start = json.indexOf("{");
  if (start < 0) return null;
  let slice = json.slice(start).trim();
  if (!slice) return null;

  // Walk to track open containers and whether we end inside a string
  const stack: string[] = [];
  let inStr = false;
  let escaped = false;
  let lastSafeIdx = -1;

  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i];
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
    } else if (ch === "{") {
      stack.push("}");
    } else if (ch === "[") {
      stack.push("]");
    } else if (ch === "}" || ch === "]") {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        if (stack.length >= 1) lastSafeIdx = i;
      }
    } else if (ch === "," && stack.length >= 1) {
      lastSafeIdx = i - 1;
    }
  }

  if (stack.length === 0 && !inStr) return slice;

  // Trim back to the last complete element/property if available
  if (lastSafeIdx > 0) {
    slice = slice.slice(0, lastSafeIdx + 1);
    // Recompute remaining open stack on trimmed slice
    const remStack: string[] = [];
    let sIn = false;
    let sEsc = false;
    for (let i = 0; i < slice.length; i += 1) {
      const ch = slice[i];
      if (sIn) {
        if (sEsc) sEsc = false;
        else if (ch === "\\") sEsc = true;
        else if (ch === '"') sIn = false;
        continue;
      }
      if (ch === '"') sIn = true;
      else if (ch === "{") remStack.push("}");
      else if (ch === "[") remStack.push("]");
      else if ((ch === "}" || ch === "]") && remStack.length > 0) remStack.pop();
    }
    return removeTrailingCommas(slice) + remStack.reverse().join("");
  }

  return null;
}

function tryParseObject(candidate: string): Record<string, unknown> | null {
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("{")) return null;
  const attempts = [
    trimmed,
    removeTrailingCommas(trimmed),
    removeTrailingCommas(escapeRawNewlinesInStrings(trimmed)),
    removeTrailingCommas(escapeRawNewlinesInStrings(repairUnescapedInnerQuotes(trimmed))),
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

  // 4. Outermost `{` .. `}` with full repair (inner quotes + trailing commas + newlines)
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const outer = tryParseObject(cleaned.slice(start, end + 1));
    if (outer) return outer;
  }

  // 5. Truncated JSON salvage (e.g. unclosed ```json or hit max_tokens mid-response)
  if (start >= 0) {
    const salvaged = repairTruncatedJson(
      escapeRawNewlinesInStrings(repairUnescapedInnerQuotes(cleaned.slice(start)))
    );
    if (salvaged) {
      const parsed = tryParseObject(salvaged);
      if (parsed) return parsed;
    }
  }

  return null;
}
