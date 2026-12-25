"use client";

import React, { useState } from "react";
import {
  X,
  Cloud,
  CloudOff,
  CheckCircle2,
  Loader2,
  UploadCloud,
  LogOut,
  ShieldCheck,
  Mail,
  Lock,
} from "lucide-react";
import type { KnowledgeState } from "@/lib/types";
import type { LocalDataSummary } from "@/lib/store";

interface CloudSyncModalProps {
  configured: boolean;
  storage: "supabase" | "local";
  userEmail: string | null;
  localSummary?: LocalDataSummary;
  onAuthChanged: () => Promise<void>;
  onMigratedState: (state: KnowledgeState) => void;
  onClose: () => void;
}

export function CloudSyncModal({
  configured,
  storage,
  userEmail,
  localSummary,
  onAuthChanged,
  onMigratedState,
  onClose,
}: CloudSyncModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: mode, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "认证失败");
        return;
      }

      if (mode === "signup" && data.needsEmailConfirm) {
        setNotice(
          "注册成功！请打开你的邮箱点击确认链接完成验证，验证后即可登录并开启 Supabase 云同步。"
        );
        return;
      }

      await onAuthChanged();
      setNotice(mode === "signin" ? "登录成功，已切换到 Supabase 云端知识库。" : "注册并登录成功！");
    } catch (err) {
      setError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signout" }),
      });
      await onAuthChanged();
      setNotice("已退出登录，当前已切换回本地模式。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "退出失败");
    } finally {
      setLoading(false);
    }
  };

  const handleMigrateLocal = async () => {
    setMigrating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/supabase/migrate-local", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "迁移失败");
        return;
      }
      if (data.state) {
        onMigratedState(data.state);
      }
      const added = data.added || {};
      const totalAdded =
        (added.documents || 0) +
        (added.vocabCards || 0) +
        (added.highlights || 0) +
        (added.concepts || 0) +
        (added.lookupHistory || 0);
      const cloudState = data.state as KnowledgeState | undefined;
      if (totalAdded === 0 && cloudState) {
        setNotice(
          `数据已在云端，无需重复导入。当前 Supabase 共保存：${cloudState.documents.length} 篇文章、${cloudState.vocabCards.length} 张词卡、${cloudState.highlights.length} 条高亮、${cloudState.concepts.length} 个概念、${cloudState.lookupHistory.length} 条查词记录。`
        );
      } else {
        setNotice(
          `迁移完成！新增同步：${added.documents || 0} 篇文章、${added.vocabCards || 0} 张词卡、${
            added.highlights || 0
          } 条高亮、${added.concepts || 0} 个概念、${added.lookupHistory || 0} 条查词记录。`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "迁移请求失败");
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-md overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                storage === "supabase"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-stone-100 text-stone-700"
              }`}
            >
              {storage === "supabase" ? (
                <Cloud className="w-4 h-4" />
              ) : (
                <CloudOff className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold text-stone-950">Supabase 云端知识库</h2>
              <p className="text-[11px] text-stone-500">
                {storage === "supabase"
                  ? "已开启多端云同步（按账号 RLS 严格隔离）"
                  : "登录后可跨设备与 Vercel 同步你的知识库"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {!configured ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              <div className="font-semibold">尚未配置 Supabase 环境变量</div>
              <p className="text-amber-800/90 leading-relaxed">
                请在 <code className="px-1 py-0.5 rounded bg-amber-100">.env.local</code> 中设置{" "}
                <code>NEXT_PUBLIC_SUPABASE_URL</code> 与{" "}
                <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> 后重启服务。
              </p>
            </div>
          ) : storage === "supabase" && userEmail ? (
            <div className="space-y-4">
              {/* Signed-in Status Card */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4" /> 已登录并连接 Supabase
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">
                    RLS 已启用
                  </span>
                </div>
                <div className="text-xs text-stone-700 font-mono bg-white/80 px-2.5 py-1.5 rounded-lg border border-emerald-100">
                  {userEmail}
                </div>
                <p className="text-[11px] text-emerald-800/80 leading-relaxed">
                  文章、高亮、词卡、概念、康奈尔笔记、对话与查词记录以 Supabase 为主实时同步，并自动镜像一份最新备份到本地{" "}
                  <code>data/knowledge-db.json</code>；AI API Key 与本地 CLI 配置仅保存在本机。
                </p>
              </div>

              {/* Local Data Migration */}
              {localSummary?.exists && localSummary.documents > 0 && (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5">
                  <div className="text-xs font-semibold text-stone-900">
                    导入本地已有知识库（合并去重）
                  </div>
                  <p className="text-[11px] text-stone-600 leading-relaxed">
                    检测到本地 <code className="px-1 bg-stone-200/70 rounded">data/knowledge-db.json</code>{" "}
                    包含 <strong>{localSummary.documents}</strong> 篇文章、
                    <strong>{localSummary.vocabCards}</strong> 张词卡、
                    <strong>{localSummary.highlights}</strong> 条高亮、
                    <strong>{localSummary.lookupHistory}</strong> 条查词记录。
                  </p>
                  <button
                    onClick={handleMigrateLocal}
                    disabled={migrating}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50"
                  >
                    {migrating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> 正在导入云端...
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-3.5 h-3.5" /> 一键导入本地知识库到 Supabase
                      </>
                    )}
                  </button>
                </div>
              )}

              <button
                onClick={handleSignOut}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" /> 退出登录（切回本地模式）
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {/* Mode Tabs */}
              <div className="grid grid-cols-2 p-1 rounded-xl bg-stone-100 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-1.5 rounded-lg transition-colors ${
                    mode === "signin"
                      ? "bg-white text-stone-950 shadow-xs"
                      : "text-stone-500 hover:text-stone-800"
                  }`}
                >
                  邮箱登录
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-1.5 rounded-lg transition-colors ${
                    mode === "signup"
                      ? "bg-white text-stone-950 shadow-xs"
                      : "text-stone-500 hover:text-stone-800"
                  }`}
                >
                  注册新账号
                </button>
              </div>

              <div>
                <label className="text-xs font-medium text-stone-700 flex items-center gap-1.5 mb-1">
                  <Mail className="w-3.5 h-3.5 text-stone-400" /> 邮箱地址
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:outline-none focus:border-stone-400"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-stone-700 flex items-center gap-1.5 mb-1">
                  <Lock className="w-3.5 h-3.5 text-stone-400" /> 密码（至少 6 位）
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:outline-none focus:border-stone-400"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {mode === "signin" ? "登录并开启云同步" : "注册账号"}
              </button>

              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-stone-50 text-[11px] text-stone-500 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  数据受 Postgres 行级安全（RLS）保护，仅本人账号可读写；AI API Key 与本地 CLI
                  路径仅留在当前设备。
                </span>
              </div>
            </form>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
              {notice}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
