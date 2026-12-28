import { siteOrigin } from "@/lib/deployment";
import { type EmailOtpType } from "@supabase/supabase-js";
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
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = sanitizeNext(searchParams.get("next"));

  const redirectTo = new URL(siteOrigin(request));
  redirectTo.pathname = next;
  redirectTo.searchParams.delete("token_hash");
  redirectTo.searchParams.delete("type");
  redirectTo.searchParams.delete("next");

  if (tokenHash && type) {
    const supabase = await createClient();
    if (supabase) {
      const { error } = await supabase.auth.verifyOtp({
        type,
        token_hash: tokenHash,
      });
      if (!error) {
        redirectTo.searchParams.set("auth", "confirmed");
        return NextResponse.redirect(redirectTo);
      }
    }
  }

  redirectTo.pathname = "/app";
  redirectTo.searchParams.set("auth_error", "confirm_failed");
  return NextResponse.redirect(redirectTo);
}
