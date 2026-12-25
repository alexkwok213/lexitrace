import { NextResponse } from "next/server";
import {
  getLocalDataSummary,
  readLocalSettings,
  readState,
  writeLocalSettings,
  writeState,
} from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { readCloudKnowledge, writeCloudKnowledge } from "@/lib/supabase/knowledge";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import type { KnowledgeState } from "@/lib/types";

export async function GET() {
  const configured = isSupabaseConfigured();
  const localSummary = getLocalDataSummary();

  if (configured) {
    try {
      const { supabase, user } = await getAuthenticatedUser();
      if (supabase && user) {
        const cloudData = await readCloudKnowledge(supabase, user.id);
        const settings = readLocalSettings();
        const fullState: KnowledgeState = { ...cloudData, settings };

        // Mirror non-empty cloud state to local JSON backup (never wipe local data on first empty login)
        const hasCloudData =
          cloudData.documents.length > 0 ||
          cloudData.vocabCards.length > 0 ||
          cloudData.highlights.length > 0 ||
          cloudData.concepts.length > 0 ||
          cloudData.lookupHistory.length > 0;
        if (hasCloudData) {
          writeState(fullState);
        }

        return NextResponse.json({
          ...fullState,
          _meta: {
            storage: "supabase" as const,
            configured: true,
            userEmail: user.email,
            localSummary: getLocalDataSummary(),
          },
        });
      }
    } catch (error) {
      return NextResponse.json(
        {
          error: error instanceof Error ? error.message : "读取 Supabase 知识库失败",
        },
        { status: 500 }
      );
    }
  }

  const state = readState();
  return NextResponse.json({
    ...state,
    settings: readLocalSettings(),
    _meta: {
      storage: "local" as const,
      configured,
      userEmail: null,
      localSummary,
    },
  });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json()) as KnowledgeState;
    if (!body || !Array.isArray(body.documents)) {
      return NextResponse.json({ error: "Invalid state payload" }, { status: 400 });
    }

    // Always keep AI settings & local CLI configuration local-only
    if (body.settings) {
      writeLocalSettings(body.settings);
    }

    if (isSupabaseConfigured()) {
      const { supabase, user } = await getAuthenticatedUser();
      if (supabase && user) {
        await writeCloudKnowledge(supabase, user.id, body);
        // Keep local knowledge-db.json mirrored with latest cloud write (no-op on read-only FS)
        writeState(body);
        return NextResponse.json({
          ok: true,
          storage: "supabase",
          updatedAt: new Date().toISOString(),
        });
      }
    }

    writeState(body);
    return NextResponse.json({
      ok: true,
      storage: "local",
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save state" },
      { status: 500 }
    );
  }
}
