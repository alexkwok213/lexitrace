import { NextResponse } from "next/server";
import { readLocalSettings, readRawLocalState, writeState } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { mergeLocalIntoCloud } from "@/lib/supabase/knowledge";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "未配置 Supabase" }, { status: 503 });
  }

  const { supabase, user } = await getAuthenticatedUser();
  if (!supabase || !user) {
    return NextResponse.json({ error: "请先登录 Supabase 账号" }, { status: 401 });
  }

  const localState = readRawLocalState();
  if (!localState) {
    return NextResponse.json({ error: "未找到本地 data/knowledge-db.json" }, { status: 404 });
  }

  try {
    const { merged, added } = await mergeLocalIntoCloud(supabase, user.id, localState);
    const fullState = {
      ...merged,
      settings: readLocalSettings(),
    };
    // Update local mirror with the merged result
    writeState(fullState);
    return NextResponse.json({
      ok: true,
      added,
      state: fullState,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "迁移失败" },
      { status: 500 }
    );
  }
}
