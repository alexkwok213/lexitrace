import { siteOrigin } from "@/lib/deployment";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

function sanitizeNext(nextParam: string | null): string {
  if (
    !nextParam ||
    !nextParam.startsWith("/") ||
    nextParam.startsWith("//") ||
    nextParam.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(nextParam)
  ) {
    return "/app";
  }
  try {
    const resolved = new URL(nextParam, "https://lexitrace.local");
    if (resolved.origin !== "https://lexitrace.local") return "/app";
  } catch {
    return "/app";
  }
  return nextParam;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = siteOrigin(request);
  const code = searchParams.get("code");
  const next = sanitizeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    if (supabase) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(`${origin}${next}`);
      }
    }
  }

  return NextResponse.redirect(`${origin}/app?auth_error=callback_failed`);
}
