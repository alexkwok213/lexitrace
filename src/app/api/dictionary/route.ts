import { NextResponse } from "next/server";
import { generateLookupCandidates, lookupBuiltinECDICT, lookupLocalDictionary } from "@/lib/local-dictionary";
import {
  buildLookupCandidateList,
  canReadHkoup,
  lookupHkoup,
  mediaType,
  mergeOxfordWithBuiltin,
  readMedia,
} from "@/lib/hkoup";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { isSameOriginRequest } from "@/lib/security";

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

async function isOwner(request: Request) {
  const owner = process.env.HKOUP_OWNER_ID;
  if (!owner || !process.env.HKOUP_DIR || !isSameOriginRequest(request)) return false;
  if (!request.headers.has("cookie") && !request.headers.has("authorization")) return false;
  const auth = await getAuthenticatedUser(request, { skipUsernameLookup: true }).catch(() => null);
  return canReadHkoup(auth?.user?.id, owner);
}

function mediaResponse(key: string, range: string | null) {
  const type = mediaType(key);
  const data = type && readMedia(key);
  if (!type || !data) return new Response(null, { status: 404, headers });
  const mediaHeaders = { ...headers, "Content-Type": type, "Accept-Ranges": "bytes" };
  // Safari probes audio with a short byte range before it requests the clip.
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (match) {
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
    if (start > end) return new Response(null, {
      status: 416, headers: { ...mediaHeaders, "Content-Range": `bytes */${data.length}` },
    });
    return new Response(new Uint8Array(data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...mediaHeaders, "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(data), { headers: { ...mediaHeaders, "Content-Length": String(data.length) } });
}

const MAX_SERVER_DICT_CACHE = 400;
const serverDictCache = new Map<string, unknown>();

function getCachedDict(key: string): unknown | undefined {
  const hit = serverDictCache.get(key);
  if (hit === undefined) return undefined;
  serverDictCache.delete(key);
  serverDictCache.set(key, hit);
  return hit;
}

function setCachedDict(key: string, value: unknown): void {
  if (serverDictCache.has(key)) {
    serverDictCache.delete(key);
  } else if (serverDictCache.size >= MAX_SERVER_DICT_CACHE) {
    const oldest = serverDictCache.keys().next().value;
    if (oldest !== undefined) serverDictCache.delete(oldest);
  }
  serverDictCache.set(key, value);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const word = (searchParams.get("word") || "").trim();
  const asset = searchParams.get("asset");
  const edition = searchParams.get("edition");
  const full = searchParams.get("full") === "1";
  const owner = await isOwner(request);
  if ((asset !== null || edition !== null) && !owner) return new Response(null, { status: 403, headers });
  if (asset !== null) return mediaResponse(asset, request.headers.get("range"));
  if (!word || word.length > 96) {
    return NextResponse.json({ error: "Invalid word parameter" }, { status: 400, headers });
  }

  const cacheKey = edition
    ? `ox-ed:${edition}:${word.toLowerCase()}`
    : `${owner ? "ox" : "pub"}:${full ? "1" : "0"}:${word.toLowerCase()}`;
  const cached = getCachedDict(cacheKey);
  if (cached !== undefined) {
    return NextResponse.json(cached, { headers });
  }

  if (owner) {
    try {
      if (edition) {
        const oxford = lookupHkoup(buildLookupCandidateList(word), edition);
        if (oxford) setCachedDict(cacheKey, oxford);
        return NextResponse.json(oxford, { status: oxford ? 200 : 404, headers });
      }
      const builtin = lookupBuiltinECDICT(word);
      const stripped = word
        .replace(/[’]/g, "'")
        .replace(/^[\s"'“”‘’()[\]{},;:!?]+|[\s"'“”‘’()[\]{},;:!?]+$/g, "");
      const extraCandidates = /[0-9+/]/.test(stripped)
        ? []
        : generateLookupCandidates(stripped || word);
      const candidates = buildLookupCandidateList(word, [
        ...extraCandidates,
        builtin?.matchedWord || "",
      ]);
      const oxford = lookupHkoup(candidates, undefined, { full });
      if (oxford) {
        const merged = mergeOxfordWithBuiltin(word, oxford, builtin);
        setCachedDict(cacheKey, merged);
        return NextResponse.json(merged, { headers });
      }
    } catch {
      console.warn("Oxford lookup unavailable");
      if (edition) return new Response(null, { status: 503, headers });
    }
  }
  const localResult = await lookupLocalDictionary(word);
  if (localResult.found) {
    setCachedDict(cacheKey, localResult);
  }
  return NextResponse.json(localResult, { headers });
}
