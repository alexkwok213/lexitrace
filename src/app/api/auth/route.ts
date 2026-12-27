import { siteOrigin } from "@/lib/deployment";
import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient, getAuthenticatedUser } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  getAllowedCorsHeaders,
  hasJsonContentType,
  isExtensionOrSameOriginRequest,
} from "@/lib/security";

import {
  isEmailIdentifier,
  isValidEmail,
  isValidUsername,
  normalizeUsername,
} from "@/lib/username";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lightweight per-instance rate limit against brute-force proxying.
const attempts = new Map<string, { count: number; resetAt: number }>();
function allowAttempt(request: Request, bucket = "auth", limit = 30): boolean {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const item = attempts.get(key);
  if (!item || item.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  item.count += 1;
  return item.count <= limit;
}

function friendlyAuthError(message: string, viaUsername = false): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) {
    return viaUsername ? "用户名或密码不正确" : "邮箱或密码不正确";
  }
  if (m.includes("user already registered")) return "该邮箱已注册，请直接登录";
  if (m.includes("email not confirmed")) return "邮箱尚未完成验证，请先查看收件箱点击确认链接";
  if (m.includes("rate limit") || m.includes("too many requests")) {
    if (m.includes("email")) return "验证邮件发送过于频繁，请稍后再试";
    return "尝试次数过多，请稍后再试";
  }
  if (m.includes("weak password")) return "密码强度不足，请使用至少 6 位的密码";
  if (m.includes("same password") || m.includes("different from the old password")) {
    return "新密码不能与当前密码相同";
  }
  if (m.includes("reauthentication") || m.includes("reauthentication nonce") || m.includes("nonce")) {
    return "为了安全，请先退出并重新登录后再修改密码";
  }
  if (m.includes("token") && (m.includes("expired") || m.includes("invalid"))) {
    return "登录状态已过期，请重新登录";
  }
  return message;
}

/**
 * Stateless anonymous client for pre-auth RPCs (username -> email lookup, availability check).
 * Never attaches or refreshes user cookies, so a stale/expired cookie in the browser can never
 * cause _recoverAndRefresh to fail these public RPC calls.
 */
function createStatelessRpcClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  if (!url || !key) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function jsonWithCors(request: Request, payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: getAllowedCorsHeaders(request) });
}

function sessionPayload(session: {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
} | null) {
  if (!session) return null;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at || null,
  };
}

async function fetchProfileUsername(
  supabase: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  userId: string,
  metadata?: Record<string, unknown> | null,
  email?: string | null
): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("profiles")
      .select("username")
      .eq("user_id", userId)
      .maybeSingle();
    const fromTable = (data as { username?: string } | null)?.username;
    if (fromTable) return fromTable;
  } catch {
    // ignore missing profiles table
  }
  if (typeof metadata?.username === "string" && metadata.username.trim()) {
    return metadata.username.trim();
  }
  return email ? email.split("@")[0] || null : null;
}

export async function OPTIONS(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, {
    status: 204,
    headers: getAllowedCorsHeaders(request),
  });
}

export async function GET(request: Request) {
  const configured = isSupabaseConfigured();
  if (!configured) {
    return jsonWithCors(request, { configured: false, user: null });
  }
  const { getAuthenticatedUser } = await import("@/lib/supabase/server");
  const { user } = await getAuthenticatedUser(request);
  return jsonWithCors(request, { configured: true, user });
}

export async function POST(request: Request) {
  if (!isExtensionOrSameOriginRequest(request)) {
    return jsonWithCors(request, { error: "请求来源不被允许" }, 403);
  }
  if (!hasJsonContentType(request)) {
    return jsonWithCors(request, { error: "请使用 application/json" }, 415);
  }
  if (!isSupabaseConfigured()) {
    return jsonWithCors(
      request,
      { error: "云端同步暂未配置，请联系站点管理员配置 Supabase。" },
      503
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return jsonWithCors(request, { error: "无法初始化云端客户端" }, 500);
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?:
        | "signin"
        | "signup"
        | "signout"
        | "refresh"
        | "check_username"
        | "update_username"
        | "change_password";
      username?: string;
      identifier?: string;
      email?: string;
      password?: string;
      currentPassword?: string;
      refreshToken?: string;
    };

    const action = body.action;

    if (action === "signout") {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (token && !token.startsWith("sb_")) {
        const { createServerClient } = await import("@supabase/ssr");
        const cfgUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
        const cfgKey =
          process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
          "";
        if (cfgUrl && cfgKey) {
          const tc = createServerClient(cfgUrl, cfgKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            cookies: { getAll: () => [], setAll: () => {} },
          });
          await tc.auth.signOut().catch(() => undefined);
        }
      }
      await supabase.auth.signOut();
      return jsonWithCors(request, { ok: true, user: null, session: null });
    }

    if (action === "refresh") {
      if (!allowAttempt(request)) {
        return jsonWithCors(request, { error: "请求过于频繁，请稍后再试" }, 429);
      }
      const refreshToken = String(body.refreshToken || "").trim();
      if (!refreshToken) {
        return jsonWithCors(request, { error: "缺少 refresh_token", code: "SESSION_EXPIRED" }, 401);
      }
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data.session) {
        return jsonWithCors(
          request,
          { error: friendlyAuthError(error?.message || "登录已过期"), code: "SESSION_EXPIRED" },
          401
        );
      }
      const username = await fetchProfileUsername(
        supabase,
        data.session.user.id,
        data.session.user.user_metadata,
        data.session.user.email
      );
      return jsonWithCors(request, {
        ok: true,
        user: { id: data.session.user.id, email: data.session.user.email || "", username },
        session: sessionPayload(data.session),
      });
    }

    if (action === "check_username") {
      if (!allowAttempt(request, "check_username", 90)) {
        return jsonWithCors(request, { error: "请求过于频繁，请稍后再试" }, 429);
      }
      const username = normalizeUsername(body.username);
      if (!isValidUsername(username)) {
        return jsonWithCors(
          request,
          { ok: true, valid: false, available: false, message: "2–32 位中文、字母、数字、_ 或 -" },
          200
        );
      }
      const rpcClient = createStatelessRpcClient() || supabase;
      const { data, error } = await rpcClient.rpc("is_username_available", {
        p_username: username,
      });
      if (error) {
        return jsonWithCors(request, { ok: false, error: "暂时无法检查用户名，请稍后再试" }, 503);
      }
      return jsonWithCors(request, {
        ok: true,
        valid: true,
        available: Boolean(data),
        message: data ? null : "该用户名已被使用",
      });
    }

    if (action === "update_username") {
      const username = normalizeUsername(body.username);
      if (!isValidUsername(username)) {
        return jsonWithCors(
          request,
          { error: "用户名需为 2–32 位中文、字母、数字、_ 或 -" },
          400
        );
      }
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userData.user) {
        return jsonWithCors(request, { error: "请先登录后再修改用户名" }, 401);
      }
      const userId = userData.user.id;
      const currentUsername = await fetchProfileUsername(
        supabase,
        userId,
        userData.user.user_metadata,
        userData.user.email
      );
      if (currentUsername && currentUsername.toLowerCase() === username.toLowerCase()) {
        return jsonWithCors(request, { ok: true, username: currentUsername });
      }
      const { data: available, error: availErr } = await (
        createStatelessRpcClient() || supabase
      ).rpc("is_username_available", { p_username: username });
      if (availErr) {
        return jsonWithCors(request, { error: "暂时无法修改用户名，请稍后再试" }, 503);
      }
      if (!available) {
        return jsonWithCors(request, { error: "该用户名已被使用，请换一个" }, 409);
      }
      const { error: profileErr } = await supabase
        .from("profiles")
        .update({
          username,
          username_key: username.toLowerCase(),
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId);
      if (profileErr) {
        const isConflict = /duplicate|unique/i.test(profileErr.message);
        return jsonWithCors(
          request,
          { error: isConflict ? "该用户名已被使用，请换一个" : "保存用户名失败，请稍后重试" },
          isConflict ? 409 : 400
        );
      }
      await supabase.auth.updateUser({
        data: { ...(userData.user.user_metadata || {}), username },
      });
      return jsonWithCors(request, { ok: true, username });
    }

    if (action === "change_password") {
      if (!allowAttempt(request, "change_password", 15)) {
        return jsonWithCors(request, { error: "尝试次数过多，请稍后再试" }, 429);
      }
      const currentPassword = String(body.currentPassword || "");
      const newPassword = String(body.password || "");
      if (!currentPassword) {
        return jsonWithCors(request, { error: "请输入当前密码" }, 400);
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        return jsonWithCors(request, { error: "新密码长度需为 6–128 位" }, 400);
      }
      if (currentPassword === newPassword) {
        return jsonWithCors(request, { error: "新密码不能与当前密码相同" }, 400);
      }

      const authResult = await getAuthenticatedUser(request);
      if (!authResult.user || !authResult.user.email || !authResult.supabase) {
        return jsonWithCors(
          request,
          { error: "登录状态已失效，请重新登录后再修改密码" },
          401
        );
      }
      const userEmail = authResult.user.email;

      const cfgUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      const cfgKey =
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        "";
      if (!cfgUrl || !cfgKey) {
        return jsonWithCors(request, { error: "云端认证暂未配置" }, 503);
      }

      // 1) Verify current password via a stateless password grant (never touches caller cookies/session).
      const verifyRes = await fetch(`${cfgUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: cfgKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail, password: currentPassword }),
        cache: "no-store",
      });
      if (!verifyRes.ok) {
        return jsonWithCors(request, { error: "当前密码不正确" }, 401);
      }
      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        access_token?: string;
        user?: { id?: string };
      };
      if (verifyData.user?.id && verifyData.user.id !== authResult.user.id) {
        return jsonWithCors(request, { error: "当前密码不正确" }, 401);
      }
      // Revoke ONLY the temporary verification session (scope=local), never the caller's session.
      if (verifyData.access_token) {
        await fetch(`${cfgUrl}/auth/v1/logout?scope=local`, {
          method: "POST",
          headers: {
            apikey: cfgKey,
            Authorization: `Bearer ${verifyData.access_token}`,
          },
          cache: "no-store",
        }).catch(() => undefined);
      }

      // 2) Update password with the caller's own authenticated context.
      const authHeader = request.headers.get("authorization") || "";
      const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const useBearer =
        Boolean(bearerToken) &&
        !bearerToken.startsWith("sb_publishable_") &&
        !bearerToken.startsWith("sb_secret_");

      if (useBearer) {
        const updateRes = await fetch(`${cfgUrl}/auth/v1/user`, {
          method: "PUT",
          headers: {
            apikey: cfgKey,
            Authorization: `Bearer ${bearerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ password: newPassword }),
          cache: "no-store",
        });
        if (!updateRes.ok) {
          const errBody = (await updateRes.json().catch(() => ({}))) as {
            msg?: string;
            message?: string;
            error_description?: string;
          };
          const raw =
            errBody.msg || errBody.message || errBody.error_description || "修改密码失败";
          return jsonWithCors(request, { error: friendlyAuthError(raw) }, 400);
        }
      } else {
        const { error: updateErr } = await authResult.supabase.auth.updateUser({
          password: newPassword,
        });
        if (updateErr) {
          return jsonWithCors(request, { error: friendlyAuthError(updateErr.message) }, 400);
        }
      }

      return jsonWithCors(request, { ok: true });
    }

    if (!allowAttempt(request)) {
      return jsonWithCors(request, { error: "尝试次数过多，请稍后再试" }, 429);
    }

    const password = body.password || "";
    if (!password || password.length < 6) {
      return jsonWithCors(request, { error: "密码长度至少需要 6 位" }, 400);
    }

    if (action === "signin") {
      const identifier = String(body.identifier ?? body.email ?? "").trim();
      if (!identifier) {
        return jsonWithCors(request, { error: "请输入用户名或邮箱" }, 400);
      }

      let loginEmail = "";
      const viaUsername = !isEmailIdentifier(identifier);
      if (!viaUsername) {
        loginEmail = identifier.toLowerCase();
      } else {
        if (!isValidUsername(identifier)) {
          return jsonWithCors(request, { error: "用户名或密码不正确" }, 401);
        }
        const rpcClient = createStatelessRpcClient() || supabase;
        let resolvedEmail: unknown = null;
        let resolveErr: { message?: string } | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await rpcClient.rpc("resolve_login_email", { p_identifier: identifier });
          resolvedEmail = r.data;
          resolveErr = r.error;
          if (!resolveErr) break;
          if (attempt === 0) await new Promise((res) => setTimeout(res, 250));
        }
        if (resolveErr) {
          console.warn("[auth] resolve_login_email failed:", resolveErr.message);
          return jsonWithCors(
            request,
            { error: "网络连接不稳定，请稍后重试，或先用邮箱登录" },
            503
          );
        }
        if (!resolvedEmail || typeof resolvedEmail !== "string") {
          return jsonWithCors(request, { error: "用户名或密码不正确" }, 401);
        }
        loginEmail = resolvedEmail;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password,
      });
      if (error) {
        return jsonWithCors(
          request,
          { error: friendlyAuthError(error.message, viaUsername) },
          401
        );
      }
      const username = data.user
        ? await fetchProfileUsername(supabase, data.user.id, data.user.user_metadata, data.user.email)
        : null;
      return jsonWithCors(request, {
        ok: true,
        user: data.user
          ? { id: data.user.id, email: data.user.email || loginEmail, username }
          : null,
        session: sessionPayload(data.session),
      });
    }

    if (action === "signup") {
      const username = normalizeUsername(body.username);
      const email = String(body.email || "").trim().toLowerCase();

      if (!username) {
        return jsonWithCors(request, { error: "请设置一个用户名" }, 400);
      }
      if (!isValidUsername(username)) {
        return jsonWithCors(
          request,
          { error: "用户名需为 2–32 位中文、字母、数字、_ 或 -" },
          400
        );
      }
      if (!email || !isValidEmail(email)) {
        return jsonWithCors(request, { error: "请输入有效的邮箱地址" }, 400);
      }

      const { data: available, error: availErr } = await (
        createStatelessRpcClient() || supabase
      ).rpc("is_username_available", { p_username: username });
      if (availErr) {
        return jsonWithCors(request, { error: "用户名服务暂时不可用，请稍后重试" }, 503);
      }
      if (!available) {
        return jsonWithCors(request, { error: "该用户名已被使用，请换一个", code: "USERNAME_TAKEN" }, 409);
      }

      const origin = siteOrigin(request);
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${origin}/auth/callback`,
          data: { username, display_name: username },
        },
      });
      if (error) {
        const msg = /database error/i.test(error.message)
          ? "该用户名刚被其他用户注册，请换一个用户名重试"
          : friendlyAuthError(error.message);
        return jsonWithCors(request, { error: msg }, 400);
      }
      // Supabase anti-enumeration returns a fake user with empty identities for existing emails.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return jsonWithCors(request, { error: "该邮箱已注册，请直接登录", code: "EMAIL_EXISTS" }, 400);
      }

      const finalUsername =
        (data.user
          ? await fetchProfileUsername(supabase, data.user.id, data.user.user_metadata, data.user.email)
          : null) || username;

      return jsonWithCors(request, {
        ok: true,
        needsEmailConfirm: !data.session,
        username: finalUsername,
        user:
          data.session && data.user
            ? { id: data.user.id, email: data.user.email || email, username: finalUsername }
            : null,
        session: sessionPayload(data.session),
      });
    }

    return jsonWithCors(request, { error: "不支持的操作" }, 400);
  } catch (error) {
    return jsonWithCors(
      request,
      { error: error instanceof Error ? error.message : "认证失败" },
      500
    );
  }
}
