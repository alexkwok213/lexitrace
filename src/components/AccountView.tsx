"use client";

import React, { useEffect, useState } from "react";
import {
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

interface AccountViewProps {
  configured: boolean;
  storageMode: "supabase" | "local" | "browser";
  userEmail: string | null;
  userUsername?: string | null;
  syncStatus: "saved" | "saving" | "error";
  localSummary?: LocalDataSummary;
  localStateToImport?: KnowledgeState | null;
  onAuthChanged: () => Promise<void>;
  onMigratedState: (state: KnowledgeState) => void;
  onOpenLogin: (mode: "signin" | "signup") => void;
  onToast?: (msg: string) => void;
}

export function AccountView({
  configured,
  storageMode,
  userEmail,
  userUsername,
  syncStatus,
  localSummary,
  localStateToImport,
  onAuthChanged,
  onMigratedState,
  onOpenLogin,
  onToast,
}: AccountViewProps) {
  const displayUsername =
    (userUsername || (userEmail ? userEmail.split("@")[0] : "") || "已登录").trim();
  const avatarChar = (Array.from(displayUsername)[0] || "U").toUpperCase();
  const isLoggedIn = storageMode === "supabase" && Boolean(userEmail || userUsername);

  // Username editing
  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameInput, setUsernameInput] = useState("");
  const [usernameHint, setUsernameHint] = useState<{
    kind: "checking" | "ok" | "error";
    text: string;
  } | null>(null);
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameNotice, setUsernameNotice] = useState<string | null>(null);

  // Password editing
  const [editingPassword, setEditingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [visibleField, setVisibleField] = useState<"current" | "new" | "confirm" | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  // Sign out & local merge
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migratedDone, setMigratedDone] = useState(false);
  const [migrateNotice, setMigrateNotice] = useState<string | null>(null);
  const [migrateError, setMigrateError] = useState<string | null>(null);

  // Escape closes inline username/password editors cleanly
  useEffect(() => {
    if (!editingUsername && !editingPassword) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditingUsername(false);
        setEditingPassword(false);
        setUsernameError(null);
        setPasswordError(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingUsername, editingPassword]);

  // Debounced availability check when editing username
  useEffect(() => {
    if (!editingUsername) {
      setUsernameHint(null);
      return;
    }
    const clean = usernameInput.trim();
    if (!clean) {
      setUsernameHint(null);
      return;
    }
    if (!isValidUsername(clean)) {
      setUsernameHint({ kind: "error", text: USERNAME_RULE_HINT });
      return;
    }
    if (clean.toLowerCase() === displayUsername.toLowerCase()) {
      setUsernameHint(null);
      return;
    }
    let cancelled = false;
    setUsernameHint({ kind: "checking", text: "正在检查…" });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check_username", username: clean }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setUsernameHint(null);
          return;
        }
        if (data.available) {
          setUsernameHint({ kind: "ok", text: "用户名可用" });
        } else {
          setUsernameHint({
            kind: "error",
            text: data.message || "该用户名已被使用",
          });
        }
      } catch {
        if (!cancelled) setUsernameHint(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [usernameInput, editingUsername, displayUsername]);

  const isUsernameUnchanged =
    usernameInput.trim().toLowerCase() === displayUsername.toLowerCase();
  const canSaveUsername =
    !savingUsername &&
    isValidUsername(usernameInput.trim()) &&
    !isUsernameUnchanged &&
    usernameHint?.kind !== "error" &&
    usernameHint?.kind !== "checking";

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveUsername) return;
    const clean = usernameInput.trim();
    setSavingUsername(true);
    setUsernameError(null);
    setUsernameNotice(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_username", username: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUsernameError(data.error || "修改用户名失败");
        return;
      }
      await onAuthChanged();
      setEditingUsername(false);
      setUsernameNotice("用户名已更新，现在可以用新用户名登录。");
      onToast?.("用户名已更新");
    } catch (err) {
      setUsernameError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setSavingUsername(false);
    }
  };

  const passwordMismatch = Boolean(
    confirmPassword && newPassword !== confirmPassword
  );
  const canSubmitPassword =
    !savingPassword &&
    currentPassword.length > 0 &&
    newPassword.length >= 6 &&
    newPassword.length <= 128 &&
    confirmPassword.length > 0 &&
    !passwordMismatch &&
    newPassword !== currentPassword;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 6) {
      setPasswordError("新密码长度至少需要 6 位");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("两次输入的新密码不一致");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("新密码不能与当前密码相同");
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "change_password",
          currentPassword,
          password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPasswordError(data.error || "修改密码失败，请稍后重试");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setVisibleField(null);
      setEditingPassword(false);
      setPasswordNotice("密码已更新，下次登录请使用新密码。");
      onToast?.("密码已更新");
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "网络请求失败");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError(null);
    setEditingUsername(false);
    setEditingPassword(false);
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "signout" }),
      });
      await onAuthChanged();
      onToast?.("已退出登录");
    } catch (err) {
      setSignOutError(err instanceof Error ? err.message : "退出登录失败");
    } finally {
      setSigningOut(false);
    }
  };

  const handleMigrateLocal = async () => {
    setMigrating(true);
    setMigrateError(null);
    setMigrateNotice(null);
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
        setMigrateError(data.error || "导入失败");
        return;
      }
      if (data.state) onMigratedState(data.state);
      const added = data.added || {};
      setMigratedDone(true);
      setMigrateNotice(
        `已合并：新增 ${added.documents || 0} 篇文章、${added.vocabCards || 0} 张词卡、${
          added.highlights || 0
        } 条高亮。`
      );
    } catch (err) {
      setMigrateError(err instanceof Error ? err.message : "导入请求失败");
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

  const renderPasswordInput = (
    field: "current" | "new" | "confirm",
    label: string,
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
    autoComplete: string
  ) => {
    const visible = visibleField === field;
    return (
      <div>
        <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">
          {label}
        </label>
        <div className="relative">
          <input
            type={visible ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            autoComplete={autoComplete}
            maxLength={128}
            className="apple-input !pr-10"
            data-testid={`pw-input-${field}`}
          />
          <button
            type="button"
            onClick={() => setVisibleField(visible ? null : field)}
            className="absolute right-2 top-1/2 -translate-y-1/2 apple-icon-btn !w-7 !h-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
            aria-label={visible ? `隐藏${label}` : `显示${label}`}
            aria-pressed={visible}
          >
            {visible ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-[640px] mx-auto">
        <div className="mb-6">
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#1d1d1f]">
            账号
          </h1>
        </div>

        {!isLoggedIn ? (
          <div className="bg-white rounded-2xl border border-black/[0.06] p-6">
            {!configured ? (
              <p className="text-[13px] text-[#6e6e73] leading-relaxed">
                当前服务未开启云端账号功能，数据保存在本机浏览器中。
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-[11px] bg-[#F5F5F7] text-[#1d1d1f] flex items-center justify-center shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-[#1d1d1f]">
                      登录或注册账号
                    </div>
                    <div className="text-[12.5px] text-[#6e6e73] mt-0.5">
                      同步文章、单词与笔记，管理用户名和密码
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenLogin("signin")}
                    className="apple-btn-primary flex-1 sm:flex-none sm:min-w-[120px]"
                    data-testid="account-login-btn"
                  >
                    登录
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLogin("signup")}
                    className="apple-btn flex-1 sm:flex-none sm:min-w-[120px]"
                  >
                    注册新账号
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Apple ID style profile header (no box) */}
            <div className="flex items-center gap-4 mb-8 px-1">
              <div className="w-14 h-14 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center text-[22px] font-semibold shrink-0 select-none shadow-[0_2px_8px_rgba(0,0,0,0.12)]">
                {avatarChar}
              </div>
              <div className="min-w-0">
                <div
                  className="text-[21px] font-semibold text-[#1d1d1f] tracking-[-0.01em] truncate"
                  data-testid="account-display-name"
                >
                  {displayUsername}
                </div>
                {userEmail && (
                  <div className="text-[13px] text-[#6e6e73] truncate mt-0.5">
                    {userEmail}
                  </div>
                )}
                <div className="flex items-center gap-1.5 text-[12px] text-[#0071E3] mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>云端同步已开启</span>
                </div>
              </div>
            </div>

            {/* Group 1: Profile */}
            <div className="mb-6">
              <div className="text-[12px] font-medium text-[#6e6e73] px-4 mb-2">
                个人信息
              </div>
              <div className="bg-white rounded-2xl border border-black/[0.06] divide-y divide-black/[0.06] overflow-hidden">
                <div className="px-4 py-3.5">
                  <div className="flex items-center justify-between gap-3 min-h-[24px]">
                    <span className="text-[13.5px] text-[#1d1d1f]">用户名</span>
                    {!editingUsername && (
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="text-[13.5px] text-[#3a3a3e] truncate"
                          data-testid="account-username-value"
                        >
                          {displayUsername}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setUsernameInput(displayUsername);
                            setEditingUsername(true);
                            setEditingPassword(false);
                            setUsernameError(null);
                            setUsernameNotice(null);
                          }}
                          className="text-[12.5px] text-[#0071E3] hover:bg-[#0071E3]/[0.07] px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                          data-testid="edit-username-btn"
                        >
                          修改
                        </button>
                      </div>
                    )}
                  </div>

                  {editingUsername && (
                    <form onSubmit={handleSaveUsername} className="pt-3 space-y-2.5">
                      <input
                        value={usernameInput}
                        onChange={(e) => {
                          setUsernameInput(e.target.value);
                          setUsernameError(null);
                        }}
                        placeholder="新的用户名"
                        aria-label="新的用户名"
                        autoComplete="username"
                        spellCheck={false}
                        maxLength={32}
                        className="apple-input"
                        autoFocus
                      />
                      {usernameHint ? (
                        <p
                          className={`text-[11.5px] ${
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
                        <p className="text-[11.5px] text-[#86868b]">
                          2–32 位中文、字母、数字、_ 或 -
                        </p>
                      )}
                      {usernameError && (
                        <div className="apple-alert-error text-[12px]" role="alert">
                          {usernameError}
                        </div>
                      )}
                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUsername(false);
                            setUsernameError(null);
                          }}
                          className="apple-btn !py-1.5 !px-3 !text-[12px]"
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={!canSaveUsername}
                          className="apple-btn-primary !py-1.5 !px-3 !text-[12px]"
                          data-testid="save-username-btn"
                        >
                          {savingUsername && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          保存
                        </button>
                      </div>
                    </form>
                  )}

                  {usernameNotice && !editingUsername && (
                    <p className="text-[12px] text-[#0071E3] mt-2 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {usernameNotice}
                    </p>
                  )}
                  {usernameError && !editingUsername && (
                    <p role="alert" className="text-[12px] text-[#D70015] mt-2">{usernameError}</p>
                  )}
                </div>

                <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <span className="text-[13.5px] text-[#1d1d1f] shrink-0">
                    登录邮箱
                  </span>
                  <span
                    className="text-[13.5px] text-[#6e6e73] text-right break-all"
                    data-testid="account-email-value"
                  >
                    {userEmail || "—"}
                  </span>
                </div>
              </div>
              <p className="text-[11.5px] text-[#86868b] px-4 mt-2">
                用户名和邮箱都可以用于登录。
              </p>
            </div>

            {/* Group 2: Password */}
            <div className="mb-6">
              <div className="text-[12px] font-medium text-[#6e6e73] px-4 mb-2">
                密码与安全
              </div>
              <div className="bg-white rounded-2xl border border-black/[0.06] overflow-hidden">
                <div className="px-4 py-3.5">
                  <div className="flex items-center justify-between gap-3 min-h-[24px]">
                    <span className="text-[13.5px] text-[#1d1d1f]">密码</span>
                    {!editingPassword && (
                      <div className="flex items-center gap-3">
                        <span className="text-[13px] text-[#98989f] tracking-[0.1em] select-none">
                          ••••••••
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPassword(true);
                            setEditingUsername(false);
                            setCurrentPassword("");
                            setNewPassword("");
                            setConfirmPassword("");
                            setPasswordError(null);
                            setPasswordNotice(null);
                          }}
                          className="text-[12.5px] text-[#0071E3] hover:bg-[#0071E3]/[0.07] px-2.5 py-1 rounded-lg transition-colors"
                          data-testid="edit-password-btn"
                        >
                          修改密码
                        </button>
                      </div>
                    )}
                  </div>

                  {editingPassword && (
                    <form onSubmit={handleChangePassword} className="pt-3 space-y-3">
                      {renderPasswordInput(
                        "current",
                        "当前密码",
                        currentPassword,
                        (v) => {
                          setCurrentPassword(v);
                          setPasswordError(null);
                        },
                        "输入当前登录密码",
                        "current-password"
                      )}
                      {renderPasswordInput(
                        "new",
                        "新密码",
                        newPassword,
                        (v) => {
                          setNewPassword(v);
                          setPasswordError(null);
                        },
                        "至少 6 位字符",
                        "new-password"
                      )}
                      {renderPasswordInput(
                        "confirm",
                        "确认新密码",
                        confirmPassword,
                        (v) => {
                          setConfirmPassword(v);
                          setPasswordError(null);
                        },
                        "再次输入新密码",
                        "new-password"
                      )}

                      {newPassword && newPassword.length < 6 && (
                        <p className="text-[11.5px] text-[#86868b]">
                          新密码至少需要 6 位字符
                        </p>
                      )}
                      {passwordMismatch && (
                        <p role="alert" className="text-[11.5px] text-[#D70015]">
                          两次输入的新密码不一致
                        </p>
                      )}
                      {passwordError && (
                        <div
                          className="apple-alert-error text-[12px]"
                          role="alert"
                          data-testid="pw-error"
                        >
                          {passwordError}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPassword(false);
                            setPasswordError(null);
                            setCurrentPassword("");
                            setNewPassword("");
                            setConfirmPassword("");
                          }}
                          className="apple-btn !py-1.5 !px-3 !text-[12px]"
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={!canSubmitPassword}
                          className="apple-btn-primary !py-1.5 !px-3 !text-[12px]"
                          data-testid="submit-password-btn"
                        >
                          {savingPassword && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          确认修改
                        </button>
                      </div>
                    </form>
                  )}

                  {passwordNotice && !editingPassword && (
                    <p
                      className="text-[12px] text-[#0071E3] mt-2.5 flex items-center gap-1.5"
                      data-testid="pw-success"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {passwordNotice}
                    </p>
                  )}
                </div>
              </div>
              <p className="text-[11.5px] text-[#86868b] px-4 mt-2">
                修改密码前需验证当前密码；修改成功后当前设备保持登录。
              </p>
            </div>

            {/* Group 3: Cloud sync */}
            <div className="mb-6">
              <div className="text-[12px] font-medium text-[#6e6e73] px-4 mb-2">
                云同步
              </div>
              <div className="bg-white rounded-2xl border border-black/[0.06] divide-y divide-black/[0.06] overflow-hidden">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[13.5px] text-[#1d1d1f]">同步状态</span>
                  <span
                    role="status"
                    aria-live="polite"
                    aria-busy={syncStatus === "saving"}
                    className="flex items-center gap-1.5 text-[12.5px] text-[#6e6e73]"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full ${
                        syncStatus === "saved"
                          ? "bg-[#1d1d1f]"
                          : syncStatus === "saving"
                          ? "bg-[#0071E3] animate-pulse"
                          : "bg-[#FF3B30]"
                      }`}
                    />
                    {syncStatus === "saved"
                      ? "已同步"
                      : syncStatus === "saving"
                      ? "正在同步…"
                      : "同步异常"}
                  </span>
                </div>

                {showImportCard && (
                  <div className="px-4 py-4 space-y-2.5">
                    <div className="text-[13px] font-medium text-[#1d1d1f]">
                      导入本机已有内容
                    </div>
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
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />{" "}
                          正在导入…
                        </>
                      ) : (
                        <>
                          <UploadCloud className="w-3.5 h-3.5" /> 合并到云端
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
              {migrateNotice && (
                <p className="text-[12px] text-[#0071E3] px-4 mt-2">{migrateNotice}</p>
              )}
              {migrateError && (
                <p role="alert" className="text-[12px] text-[#D70015] px-4 mt-2">{migrateError}</p>
              )}
            </div>

            {/* Sign out */}
            <div className="bg-white rounded-2xl border border-black/[0.06] overflow-hidden mb-8">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full px-4 py-3.5 flex items-center justify-center gap-2 text-[13.5px] font-medium text-[#D70015] hover:bg-black/[0.02] active:scale-[0.99] transition-all disabled:opacity-50"
                data-testid="account-signout-btn"
              >
                {signingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
                退出登录
              </button>
              {signOutError && (
                <div role="alert" className="px-4 pb-3 text-center text-[12px] text-[#D70015]">
                  {signOutError}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
