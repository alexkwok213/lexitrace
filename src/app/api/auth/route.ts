import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient, getAuthenticatedUser } from "@/lib/supabase/server";

export async function GET() {
  const configured = isSupabaseConfigured();
  if (!configured) {
    return NextResponse.json({ configured: false, user: null });
  }
  const { user } = await getAuthenticatedUser();
  return NextResponse.json({ configured: true, user });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "未配置 Supabase 环境变量（NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）" },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "无法初始化 Supabase 客户端" }, { status: 500 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: "signin" | "signup" | "signout";
      email?: string;
      password?: string;
    };

    const action = body.action;

    if (action === "signout") {
      await supabase.auth.signOut();
      return NextResponse.json({ ok: true, user: null });
    }

    const email = body.email?.trim() || "";
    const password = body.password || "";

    if (!email || !password) {
      return NextResponse.json({ error: "请输入邮箱和密码" }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "密码长度至少需要 6 位" }, { status: 400 });
    }

    if (action === "signin") {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 401 });
      }
      return NextResponse.json({
        ok: true,
        user: data.user ? { id: data.user.id, email: data.user.email || email } : null,
      });
    }

    if (action === "signup") {
      const origin = new URL(request.url).origin;
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${origin}/auth/callback`,
        },
      });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      const needsEmailConfirm = !data.session;
      return NextResponse.json({
        ok: true,
        needsEmailConfirm,
        user:
          data.session && data.user
            ? { id: data.user.id, email: data.user.email || email }
            : null,
      });
    }

    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "认证失败" },
      { status: 500 }
    );
  }
}
