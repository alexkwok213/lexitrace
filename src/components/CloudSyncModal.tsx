"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Cloud,
  CheckCircle2,
  Loader2,
  UploadCloud,
  LogOut,
  Eye,
  EyeOff,
} from "lucide-react";
import type { KnowledgeState } from "@/lib/types";
import type { LocalDataSummary } from "@/lib/store";
import { formatLocalSummaryParts } from "@/lib/local-data-summary";
import { isValidUsername, USERNAME_RULE_HINT } from "@/lib/username";

interface CloudSyncModalProps {
  configured: boolean;
  storage: "supabase" | "local" | "browser";
  userEmail: string | null;
  userUsername?: string | null;
  localSummary?: LocalDataSummary;
  localStateToImport?: KnowledgeState | null;
  initialMode?: "signin" | "signup";
  onAuthChanged: () => Promise<void>;
  onMigratedState: (state: KnowledgeState) => void;
  onClose: () => void;
}


export function CloudSyncModal({
  configured,
  storage,
  userEmail,
  userUsername,
  localSummary,
  localStateToImport,
  initialMode = "signin",
  onAuthChanged,
  onMigratedState,
  onClose,
}: CloudSyncModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [usernameHint, setUsernameHint] = useState<{
    kind: "checking" | "ok" | "error";
    text: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [migratedDone, setMigratedDone] = useState(false);

  const [editingUsername, setEditingUsername] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [savingUsername, setSavingUsername] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // Debounced username availability check during signup
  useEffect(() => {
    if (mode !== "signup") {
      setUsernameHint(null);
      return;
    }
    const clean = username.trim();
    if (!clean) {
      setUsernameHint(null);
      return;
    }
    if (!isValidUsername(clean)) {
      setUsernameHint({ kind: "error", text: USERNAME_RULE_HINT });
      return;
    }
    setUsernameHint({ kind: "checking", text: "正在检查…" });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_username", username: clean }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setUsernameHint(null);
          return;
        }
        if (data.available) {
          setUsernameHint({ kind: "ok", text: "该用户名可用" });
        } else {
          setUsernameHint({ kind: "error", text: data.message || "该用户名已被使用" });
        }
      } catch {
        setUsernameHint(null);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [username, mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const payload =
        mode === "signin"
          ? { action: mode, identifier: identifier.trim(), password }
          : { action: mode, username: username.trim(), email: email.trim(), password };

      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || (mode === "signin" ? "登录失败" : "注册失败"));
        return;
      }

      if (mode === "signup" && data.needsEmailConfirm) {
        setIdentifier(username.trim());
        setPassword("");
        setUsername("");
        setEmail("");
        setUsernameHint(null);
        setMode("signin");
        setNotice(
          `账号「${data.username || username.trim()}」已创建。确认邮件已发送至 ${email.trim()}，点击邮件里的链接后即可用用户名或邮箱登录。`
        );
        return;
      }

      await onAuthChanged();
      setPassword("");
      onClose();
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
    setEditingUsername(false);
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signout" }),
      });
      await onAuthChanged();
      setNotice("已退出登录。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "退出失败");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newUsername.trim();
    if (!isValidUsername(clean)) {
      setError("用户名需为 2–32 位中文、字母、数字、_ 或 -");
      return;
    }
    setSavingUsername(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_username", username: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "修改用户名失败");
        return;
      }
      await onAuthChanged();
      setEditingUsername(false);
      setNotice("用户名已更新，之后可以用新用户名登录。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setSavingUsername(false);
    }
  };

  const handleMigrateLocal = async () => {
    setMigrating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/supabase/migrate-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          localStateToImport ? { localState: localStateToImport } : {}
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "导入失败");
        return;
      }
      if (data.state) {
        onMigratedState(data.state);
      }
      const added = data.added || {};
      setMigratedDone(true);
      setNotice(
        `导入完成：新增 ${added.documents || 0} 篇文章、${added.vocabCards || 0} 张词卡、${
          added.highlights || 0
        } 条高亮。`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "导入请求失败");
    } finally {
      setMigrating(false);
    }
  };

  const summaryCounts = localSummary
    ? localSummary.documents +
      localSummary.vocabCards +
      localSummary.highlights +
      localSummary.concepts +
      localSummary.lookupHistory
    : 0;
  const showImportCard =
    Boolean(localSummary) && summaryCounts > 0 && !migratedDone;

  const isLoggedIn = storage === "supabase" && Boolean(userEmail || userUsername);

  return (
    <div
      className="fixed inset-0 z-50 apple-modal-backdrop flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="cloud-sync-modal-title" className="apple-modal w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="px-6 pt-5 pb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[9px] bg-[#F5F5F7] text-[#1d1d1f] flex items-center justify-center">
              <Cloud className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="cloud-sync-modal-title" className="text-[16px] font-semibold text-[#1d1d1f]">账号与同步</h2>
              <p className="text-[12px] text-[#86868b]">在多台设备间同步文章、单词与笔记</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="apple-icon-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" aria-label="关闭">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pb-6 space-y-4">
          {!configured ? (
            <div className="p-4 rounded-2xl bg-[#F5F5F7] text-[13px] text-[#3a3a3e] leading-relaxed">
              当前服务未开启云同步。你的数据会保存在当前浏览器中。
            </div>
          ) : isLoggedIn ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#F5F5F7] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#0071E3]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 云端同步已开启
                  </div>
                  {!editingUsername && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewUsername(userUsername || "");
                        setEditingUsername(true);
                        setError(null);
                      }}
                      className="text-[12px] text-[#0071E3] hover:underline"
                    >
                      修改用户名
                    </button>
                  )}
                </div>
                <div>
                  <div className="text-[17px] font-semibold text-[#1d1d1f] tracking-[-0.01em] break-all">
                    {userUsername || (userEmail ? userEmail.split("@")[0] : "已登录")}
                  </div>
                  {userEmail && (
                    <div className="text-[12.5px] text-[#6e6e73] break-all mt-0.5">{userEmail}</div>
                  )}
                </div>

                {editingUsername && (
                  <form onSubmit={handleSaveUsername} className="pt-1 space-y-2">
                    <input
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder="新的用户名"
                      autoComplete="username"
                      spellCheck={false}
                      maxLength={32}
                      className="apple-input"
                      autoFocus
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingUsername(false)}
                        className="apple-btn !py-1.5 !px-3 !text-[12px]"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        disabled={savingUsername || !newUsername.trim()}
                        className="apple-btn-primary !py-1.5 !px-3 !text-[12px]"
                      >
                        {savingUsername && <Loader2 className="w-3 h-3 animate-spin" />}
                        保存
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {showImportCard && (
                <div className="p-4 rounded-2xl border border-black/[0.08] space-y-2.5">
                  <div className="text-[13px] font-medium text-[#1d1d1f]">导入本机已有内容</div>
                  <p className="text-[12px] text-[#6e6e73] leading-relaxed">
                    {formatLocalSummaryParts(localSummary).join("、")}。合并时会自动去重。
                  </p>
                  <button
                    type="button"
                    onClick={handleMigrateLocal}
                    disabled={migrating}
                    className="apple-btn-primary w-full"
                  >
                    {migrating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> 正在导入…
                      </>
                    ) : (
                      <>
                        <UploadCloud className="w-3.5 h-3.5" /> 合并到云端
                      </>
                    )}
                  </button>
                </div>
              )}

              <button type="button" onClick={handleSignOut} disabled={loading} className="apple-btn w-full">
                <LogOut className="w-3.5 h-3.5" /> 退出登录
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {storage === "browser" && (
                <p className="text-[12.5px] text-[#6e6e73] leading-relaxed bg-[#F5F5F7] rounded-xl p-3">
                  当前数据保存在此浏览器中。登录后可开启多端同步，并把本机已有内容合并到云端。
                </p>
              )}

              <div className="apple-segmented w-full flex">
                <button
                  type="button"
                  className="flex-1"
                  data-active={mode === "signin"}
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                    setUsernameHint(null);
                  }}
                >
                  登录
                </button>
                <button
                  type="button"
                  className="flex-1"
                  data-active={mode === "signup"}
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                    setNotice(null);
                  }}
                >
                  注册
                </button>
              </div>

              {mode === "signup" && (
                <div>
                  <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">用户名</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="你的专属用户名"
                    autoComplete="username"
                    spellCheck={false}
                    maxLength={32}
                    className="apple-input"
                  />
                  {usernameHint ? (
                    <p
                      className={`text-[11.5px] mt-1.5 ${
                        usernameHint.kind === "error"
                          ? "text-[#D70015]"
                          : usernameHint.kind === "ok"
                          ? "text-[#0071E3]"
                          : "text-[#86868b]"
                      }`}
                    >
                      {usernameHint.text}
                    </p>
                  ) : (
                    <p className="text-[11.5px] text-[#86868b] mt-1.5">2–32 位中文、字母、数字、_ 或 -，登录时可用</p>
                  )}
                </div>
              )}

              {mode === "signup" ? (
                <div>
                  <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">邮箱</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    spellCheck={false}
                    className="apple-input"
                  />
                  <p className="text-[11.5px] text-[#86868b] mt-1.5">用于接收验证邮件和找回密码</p>
                </div>
              ) : (
                <div>
                  <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">用户名或邮箱</label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="输入用户名或邮箱"
                    autoComplete="username"
                    spellCheck={false}
                    className="apple-input"
                  />
                </div>
              )}

              <div>
                <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">密码</label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 6 位"
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    className="apple-input !pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 apple-icon-btn !w-7 !h-7"
                    aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                aria-busy={loading}
                disabled={
                  loading ||
                  (mode === "signup" && Boolean(usernameHint && usernameHint.kind === "error"))
                }
                className="apple-btn-primary w-full !py-2.5"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {mode === "signin" ? "登录" : "注册并发送验证邮件"}
              </button>
            </form>
          )}

          {error && (
            <div role="alert" className="apple-alert-error text-[12.5px]">
              {error}
            </div>
          )}

          {notice && (
            <div role="status" aria-live="polite" className="p-3 rounded-xl bg-[#0071E3]/[0.06] text-[12.5px] text-[#0071E3] leading-relaxed">
              {notice}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
