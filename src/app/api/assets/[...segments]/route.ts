import { NextResponse } from "next/server";
import {
  ASSET_BUCKET,
  guessMimeType,
  readLocalAsset,
  sanitizeAssetFilename,
  sanitizeSegment,
} from "@/lib/asset-storage";
import { isHostedDeployment } from "@/lib/deployment";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

function isSvgAsset(filename: string, mimeType: string): boolean {
  return mimeType.toLowerCase().includes("svg") || filename.toLowerCase().endsWith(".svg");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ segments: string[] }> }
) {
  const { segments } = await context.params;
  if (!Array.isArray(segments) || segments.length < 3) {
    return NextResponse.json({ error: "Invalid asset path" }, { status: 400 });
  }

  const mode = segments[0];

  if (mode === "local" && segments.length === 3) {
    if (isHostedDeployment()) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }
    const [, docId, filename] = segments;
    const found = readLocalAsset(docId, filename);
    if (!found) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }
    const svg = isSvgAsset(filename, found.mimeType);
    return new NextResponse(new Uint8Array(found.buffer), {
      status: 200,
      headers: {
        "Content-Type": found.mimeType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        ...(svg
          ? {
              "Content-Security-Policy": "default-src 'none'; sandbox",
              "Content-Disposition": "attachment",
            }
          : {}),
      },
    });
  }

  if (mode === "sb" && segments.length === 4) {
    if (!isSupabaseConfigured()) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }
    const [, userId, docId, filename] = segments;
    const { supabase, user } = await getAuthenticatedUser();
    if (!supabase || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (sanitizeSegment(user.id) !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (
      !filename ||
      filename.includes("..") ||
      filename.includes("/") ||
      filename.includes("\\") ||
      sanitizeAssetFilename(filename) !== filename
    ) {
      return NextResponse.json({ error: "Invalid asset filename" }, { status: 400 });
    }
    const objectPath = `${userId}/${sanitizeSegment(docId)}/${filename}`;
    const storageClient = getSupabaseAdminClient() || supabase;
    const { data, error } = await storageClient.storage.from(ASSET_BUCKET).download(objectPath);
    if (error || !data) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }

    const arrayBuffer = await data.arrayBuffer();
    const mimeType = data.type || guessMimeType(filename);
    const svg = isSvgAsset(filename, mimeType);
    return new NextResponse(new Uint8Array(arrayBuffer), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        ...(svg
          ? {
              "Content-Security-Policy": "default-src 'none'; sandbox",
              "Content-Disposition": "attachment",
            }
          : {}),
      },
    });
  }

  return NextResponse.json({ error: "Invalid asset route" }, { status: 400 });
}
