import { NextResponse, type NextRequest } from "next/server";
import { evaluateVocabProfile } from "@/lib/vocab-profile";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 512 * 1024;
const WORD_RE = /^[a-z][a-z'-]{1,28}$/;

export async function POST(request: NextRequest) {
  try {
    const contentLength = Number(request.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return NextResponse.json(
        { available: false, error: "请求体过大" },
        { status: 413 }
      );
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { available: false, error: "请求体过大" },
        { status: 413 }
      );
    }

    const body = (rawText ? JSON.parse(rawText) : null) as {
      masteredWords?: unknown;
      learningWords?: unknown;
      encounteredWords?: unknown;
      totalWordsRead?: unknown;
    } | null;

    const toUniqueWordArray = (v: unknown, limit: number): string[] => {
      if (!Array.isArray(v)) return [];
      const seen = new Set<string>();
      for (const item of v) {
        if (typeof item !== "string") continue;
        const low = item.trim().toLowerCase();
        if (!WORD_RE.test(low)) continue;
        seen.add(low);
        if (seen.size >= limit) break;
      }
      return Array.from(seen);
    };

    const masteredWords = toUniqueWordArray(body?.masteredWords, 8000);
    const learningWords = toUniqueWordArray(body?.learningWords, 8000);
    const encounteredWords = toUniqueWordArray(body?.encounteredWords, 12000);
    const totalWordsRead =
      typeof body?.totalWordsRead === "number" && Number.isFinite(body.totalWordsRead)
        ? Math.max(0, body.totalWordsRead)
        : 0;

    const result = evaluateVocabProfile({
      masteredWords,
      learningWords,
      encounteredWords,
      totalWordsRead,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        available: false,
        error: err instanceof Error ? err.message : "评估词汇画像失败",
      },
      { status: 500 }
    );
  }
}
