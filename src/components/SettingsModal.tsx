"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Download,
  Upload,
  Check,
  RefreshCw,
  Loader2,
  Eye,
  EyeOff,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import type {
  AIProviderProfile,
  AIProfilesStore,
  AISettings,
  EngineMode,
  KnowledgeState,
  LocalCLITool,
} from "@/lib/types";
import type { DetectedCLI } from "@/lib/local-cli";
import {
  downloadBinaryFile,
  downloadTextFile,
  exportObsidianVaultZip,
  exportVocabToAnkiTsv,
  exportWeeklyDigestMarkdown,
  parseBackupJson,
} from "@/lib/knowledge-export";
import { useConfirm } from "./ConfirmDialog";
import {
  AI_PROFILES_CHANGED_EVENT,
  genProfileId,
  loadAIProfilesStore,
  profileToAISettings,
  removeProfileFromStore,
  saveAIProfilesStore,
  suggestProfileName,
  upsertProfileInStore,
} from "@/lib/ai-profiles";

interface SettingsModalProps {
  settings: AISettings;
  fullState: KnowledgeState;
  onSaveSettings: (settings: AISettings) => void;
  onImportBackup?: (imported: KnowledgeState) => void;
  onClose: () => void;
  onProfilesChange?: (store: AIProfilesStore) => void | Promise<void>;
  cloudSyncSignedIn?: boolean;
}

const PRESETS: {
  label: string;
  provider: AISettings["provider"];
  baseUrl: string;
  model: string;
}[] = [
  {
    label: "Gemini",
    provider: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
  },
  {
    label: "OpenAI",
    provider: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    label: "DeepSeek",
    provider: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  {
    label: "通义千问",
    provider: "openai-compatible",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
];

function isLocalCliClientHost(): boolean {
  if (typeof window === "undefined") return false;
  const h = window.location.hostname;
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]";
}

function maskedKey(key: string): string {
  const k = key.trim();
  if (!k) return "未填 Key";
  if (k.length <= 6) return "••••";
  return `••••${k.slice(-4)}`;
}

export function SettingsModal({
  settings,
  fullState,
  onSaveSettings,
  onImportBackup,
  onClose,
  onProfilesChange,
  cloudSyncSignedIn = false,
}: SettingsModalProps) {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const [draft, setDraft] = useState<AISettings>(() => ({
    ...settings,
    lookupEngine: settings.lookupEngine || "http-api",
    chatEngine: settings.chatEngine || "http-api",
    cliTool: settings.cliTool || "claude",
    cliCustomCommand: settings.cliCustomCommand || "",
    cliModel: settings.cliModel || "",
    cliAllowWorkspaceRead: Boolean(settings.cliAllowWorkspaceRead),
    cliWorkspaceDir: settings.cliWorkspaceDir || "",
  }));

  const [profiles, setProfiles] = useState<AIProviderProfile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");
  const [inlineSavedText, setInlineSavedText] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<"api" | "cli" | "backup">("api");
  const [cliAvailable, setCliAvailable] = useState<boolean | null>(() => (isLocalCliClientHost() ? null : false));
  const [detectedCLIs, setDetectedCLIs] = useState<DetectedCLI[]>([]);
  const [scanningCLIs, setScanningCLIs] = useState(false);
  const [testingCLI, setTestingCLI] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(false);

  // Load profiles and keep in sync with cross-component updates
  useEffect(() => {
    const initial = loadAIProfilesStore(settings);
    setProfiles(initial.profiles);
    setActiveId(initial.activeId);
    const activeProf =
      initial.profiles.find((p) => p.id === initial.activeId) || initial.profiles[0] || null;
    if (activeProf) {
      setEditingId(activeProf.id);
      setProfileName(activeProf.name);
      setDraft((d) => ({
        ...d,
        provider: activeProf.provider,
        baseUrl: activeProf.baseUrl,
        model: activeProf.model,
        apiKey: activeProf.apiKey,
      }));
    }

    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail as { activeId: string | null; profiles: AIProviderProfile[] } | undefined;
      const next = detail && Array.isArray(detail.profiles) ? detail : loadAIProfilesStore(settings);
      setProfiles(next.profiles);
      setActiveId(next.activeId);
    };
    window.addEventListener(AI_PROFILES_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_PROFILES_CHANGED_EVENT, onChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  const cleanDraftSettings = (s: AISettings): AISettings =>
    cliAvailable === false
      ? { ...s, lookupEngine: "http-api", chatEngine: "http-api" }
      : s;

  const notifyProfilesChange = (store: AIProfilesStore) => {
    if (onProfilesChange) {
      void Promise.resolve(onProfilesChange(store)).catch(() => undefined);
    }
  };

  const activeProfile = profiles.find((p) => p.id === activeId) || null;

  const loadProfileIntoForm = (p: AIProviderProfile) => {
    setInlineSavedText(null);
    setApiTestResult(null);
    setEditingId(p.id);
    setProfileName(p.name);
    setDraft((d) => ({
      ...d,
      provider: p.provider,
      baseUrl: p.baseUrl,
      model: p.model,
      apiKey: p.apiKey,
    }));
  };

  const handleNewProfile = (preset = PRESETS[0]) => {
    setInlineSavedText(null);
    setEditingId(null);
    setProfileName("");
    setDraft((d) => ({
      ...d,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.model,
      apiKey: "",
      lookupEngine: "http-api",
      chatEngine: "http-api",
    }));
    setApiTestResult(null);
  };

  const handleActivateProfile = (p: AIProviderProfile) => {
    const nextStore = { ...loadAIProfilesStore(settings), activeId: p.id };
    saveAIProfilesStore(nextStore);
    notifyProfilesChange(nextStore);
    const nextSettings = cleanDraftSettings(profileToAISettings(p, draft));
    onSaveSettings(nextSettings);
    setDraft(nextSettings);
    setEditingId(p.id);
    setProfileName(p.name);
    setInlineSavedText(`已切换到「${p.name}」`);
  };

  const handleSaveProfileForm = (activate: boolean, closeAfter: boolean) => {
    if (!draft.baseUrl.trim()) {
      setApiTestResult({ ok: false, text: "请填写 Base URL" });
      return;
    }
    if (!draft.model.trim()) {
      setApiTestResult({ ok: false, text: "请填写模型名称" });
      return;
    }

    const store = loadAIProfilesStore(settings);
    const existing = editingId ? store.profiles.find((p) => p.id === editingId) : undefined;
    const id = existing ? existing.id : genProfileId();
    const desiredName =
      profileName.trim() ||
      existing?.name ||
      suggestProfileName(draft.provider, draft.baseUrl);

    let candidate: AIProviderProfile = {
      id,
      name: desiredName,
      provider: draft.provider,
      baseUrl: draft.baseUrl.trim(),
      model: draft.model.trim(),
      apiKey: draft.apiKey.trim(),
      updatedAt: new Date().toISOString(),
    };
    const withProfile = upsertProfileInStore(store, candidate);
    const savedProfile = withProfile.profiles.find((p) => p.id === id) || candidate;
    candidate = savedProfile;

    // Editing the active profile updates the live config too; "仅保存到列表" keeps a non-active profile inactive.
    const shouldActivate = activate || store.activeId === id;
    const nextStore = {
      ...withProfile,
      activeId: shouldActivate ? id : store.activeId,
    };
    saveAIProfilesStore(nextStore);
    notifyProfilesChange(nextStore);

    setEditingId(id);
    setProfileName(candidate.name);
    setProfiles(nextStore.profiles);
    setActiveId(nextStore.activeId);

    if (shouldActivate) {
      const nextSettings = cleanDraftSettings(profileToAISettings(candidate, draft));
      setDraft(nextSettings);
      onSaveSettings(nextSettings);
    }

    if (closeAfter) {
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 400);
    } else {
      setInlineSavedText(shouldActivate ? "已保存并生效" : "已存入列表，当前接口未变");
    }
  };

  const handleDeleteProfile = async (p: AIProviderProfile) => {
    const ok = await confirm({
      title: `删除接口「${p.name}」？`,
      message: "会从你的接口列表中移除，不影响你的文章与学习记录。",
      confirmLabel: "删除",
    });
    if (!ok) return;

    const store = loadAIProfilesStore(settings);
    const wasActive = store.activeId === p.id;
    const nextStore = removeProfileFromStore(store, p.id);
    saveAIProfilesStore(nextStore);
    notifyProfilesChange(nextStore);
    setProfiles(nextStore.profiles);
    setActiveId(nextStore.activeId);

    if (wasActive) {
      const nextActive = nextStore.profiles.find((x) => x.id === nextStore.activeId) || null;
      if (nextActive) {
        const nextSettings = cleanDraftSettings(profileToAISettings(nextActive, draft));
        onSaveSettings(nextSettings);
        setDraft(nextSettings);
        setEditingId(nextActive.id);
        setProfileName(nextActive.name);
        setInlineSavedText(`已删除，并切换到「${nextActive.name}」`);
      } else {
        const nextSettings = cleanDraftSettings({ ...draft, apiKey: "" });
        onSaveSettings(nextSettings);
        setDraft(nextSettings);
        setEditingId(null);
        setProfileName("");
        setInlineSavedText("已删除最后一个接口配置");
      }
    } else if (editingId === p.id) {
      const fallback = nextStore.profiles.find((x) => x.id === nextStore.activeId) || nextStore.profiles[0];
      if (fallback) {
        loadProfileIntoForm(fallback);
      } else {
        handleNewProfile();
      }
    }
  };

  const scanLocalCLIs = async () => {
    if (!isLocalCliClientHost()) {
      setCliAvailable(false);
      setDetectedCLIs([]);
      setScanningCLIs(false);
      return;
    }
    setScanningCLIs(true);
    try {
      const res = await fetch("/api/cli-status");
      const data = await res.json();
      const available = Boolean(data.available);
      setCliAvailable(available);
      if (Array.isArray(data.clis)) setDetectedCLIs(data.clis);
    } catch {
      setCliAvailable(false);
    } finally {
      setScanningCLIs(false);
    }
  };

  useEffect(() => {
    if (isLocalCliClientHost()) {
      void scanLocalCLIs();
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector('[role="alertdialog"]')) return;
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const handleTestCLI = async () => {
    setTestingCLI(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/cli-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tool: draft.cliTool || "claude",
          customCommand: draft.cliCustomCommand,
          model: draft.cliModel,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setTestResult({
          ok: true,
          text: `连接成功（${(data.elapsedMs / 1000).toFixed(1)} 秒）`,
        });
      } else {
        setTestResult({ ok: false, text: data.error || "连接失败" });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : "请求失败",
      });
    } finally {
      setTestingCLI(false);
    }
  };

  const handleTestApi = async () => {
    setTestingApi(true);
    setApiTestResult(null);
    setInlineSavedText(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "lookup",
          mode: "word",
          selectedText: "serendipity",
          contextSentence: "It was pure serendipity that we met.",
          settings: { ...draft, lookupEngine: "http-api", chatEngine: "http-api" },
        }),
      });
      const data = await res.json();
      if (res.ok && !data.usedMock && data.translation) {
        setApiTestResult({ ok: true, text: "连接成功，API 可正常使用" });
      } else {
        setApiTestResult({ ok: false, text: data.error || "连接失败，请检查 Key 与模型名称" });
      }
    } catch (err) {
      setApiTestResult({
        ok: false,
        text: err instanceof Error ? err.message : "网络请求失败",
      });
    } finally {
      setTestingApi(false);
    }
  };

  const handleBottomSave = () => {
    if (activeSection === "api") {
      handleSaveProfileForm(true, true);
      return;
    }
    onSaveSettings(cleanDraftSettings(draft));
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 400);
  };

  const exportJson = () => {
    const safeState: KnowledgeState = {
      ...fullState,
      settings: { ...fullState.settings, apiKey: "" },
    };
    const blob = new Blob([JSON.stringify(safeState, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lexitrace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportAnkiTsv = () => {
    const tsv = exportVocabToAnkiTsv(fullState.vocabCards, fullState.highlights);
    const blob = new Blob([tsv], { type: "text/tab-separated-values;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lexitrace-anki-${new Date().toISOString().slice(0, 10)}.tsv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onImportBackup) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed.ok) {
        setImportFeedback({ ok: false, text: parsed.error });
        return;
      }
      onImportBackup(parsed.state);
      setImportFeedback({
        ok: true,
        text: `已安全合并：${parsed.counts.documents} 篇文章 · ${parsed.counts.vocabCards} 张词卡 · ${parsed.counts.highlights} 条划线 · ${parsed.counts.concepts} 个概念`,
      });
    } catch {
      setImportFeedback({ ok: false, text: "读取备份文件失败，请重试。" });
    }
  };

  const exportObsidianVault = () => {
    const { bytes, fileCount } = exportObsidianVaultZip(fullState);
    downloadBinaryFile(
      `lexitrace-obsidian-vault-${new Date().toISOString().slice(0, 10)}.zip`,
      bytes
    );
    setImportFeedback({
      ok: true,
      text: `已打包导出 Obsidian 整库（共 ${fileCount} 个 Markdown 文件，含复盘台与双链）`,
    });
  };

  const exportWeeklyDigest = () => {
    downloadTextFile(
      `lexitrace-weekly-digest-${new Date().toISOString().slice(0, 10)}.md`,
      exportWeeklyDigestMarkdown({ state: fullState, days: 7 })
    );
  };

  const exportMarkdown = () => {
    const lines: string[] = [
      `# LexiTrace 导出（${new Date().toISOString().slice(0, 10)}）`,
      "",
      "## 单词",
      ...(fullState.vocabCards.length
        ? fullState.vocabCards.map((v) => `- **${v.word}** ${v.phonetic || ""} — ${v.meaning}`)
        : ["（空）"]),
      "",
      "## 句子",
      ...(fullState.highlights.filter((h) => h.type === "sentence").length
        ? fullState.highlights
            .filter((h) => h.type === "sentence")
            .map(
              (s) =>
                `- ${s.selectedText}${s.translation ? `\n  - 译文：${s.translation}` : ""}`
            )
        : ["（空）"]),
      "",
      "## 概念",
      ...(fullState.concepts.length
        ? fullState.concepts.map((c) => `- **${c.title}**：${c.summary}`)
        : ["（空）"]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lexitrace-notes-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const setEngine = (field: "lookupEngine" | "chatEngine", mode: EngineMode) => {
    setDraft((d) => ({ ...d, [field]: mode }));
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 apple-modal-backdrop flex items-center justify-center p-3 sm:p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div role="dialog" aria-modal="true" aria-labelledby="settings-modal-title" className="apple-modal w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <div className="px-6 pt-5 pb-4 flex items-center justify-between shrink-0">
            <h2 id="settings-modal-title" className="text-[17px] font-semibold text-[#1d1d1f]">设置</h2>
            <button type="button" onClick={onClose} className="apple-icon-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" aria-label="关闭设置">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-6 pb-3 shrink-0">
            <div
              role="tablist"
              aria-label="设置分类"
              className="apple-segmented w-full grid"
              style={{ gridTemplateColumns: cliAvailable === false ? "1fr 1fr" : "1fr 1fr 1fr" }}
            >
              <button type="button" role="tab" aria-selected={activeSection === "api"} data-active={activeSection === "api"} onClick={() => setActiveSection("api")}>
                AI 服务
              </button>
              {cliAvailable !== false && (
                <button type="button" role="tab" aria-selected={activeSection === "cli"} data-active={activeSection === "cli"} onClick={() => setActiveSection("cli")}>
                  本地 CLI
                </button>
              )}
              <button type="button" role="tab" aria-selected={activeSection === "backup"} data-active={activeSection === "backup"} onClick={() => setActiveSection("backup")}>
                导出备份
              </button>
            </div>
          </div>

          <div className="px-6 pb-5 pt-2 overflow-y-auto flex-1 text-[13px] space-y-5">
            {activeSection === "api" && (
              <div className="space-y-5">
                {/* Saved profiles */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[#6e6e73] tabular-nums">
                      我的接口{profiles.length > 0 ? `（${profiles.length}）` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNewProfile()}
                      className="apple-btn !py-1 !px-2.5 !text-[12px]"
                    >
                      <Plus className="w-3 h-3" /> 新建接口
                    </button>
                  </div>

                  {profiles.length > 0 ? (
                    <div className="space-y-2">
                      {profiles.map((p) => {
                        const isActive = p.id === activeId;
                        const isEditing = p.id === editingId;
                        return (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between gap-3 p-3 rounded-2xl border transition-colors ${
                              isEditing
                                ? "border-[#0071E3]/45 bg-[#0071E3]/[0.03]"
                                : "border-black/[0.08] bg-white hover:border-black/15"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => loadProfileIntoForm(p)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-[13px] font-medium text-[#1d1d1f] truncate">
                                  {p.name}
                                </span>
                                {isActive && (
                                  <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[#0071E3]/10 text-[#0071E3] text-[10.5px] font-medium">
                                    使用中
                                  </span>
                                )}
                              </div>
                              <div className="text-[11.5px] text-[#6e6e73] truncate mt-0.5">
                                {p.model} · {maskedKey(p.apiKey)}
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleActivateProfile(p)}
                                  className="apple-btn !py-1 !px-2.5 !text-[11.5px]"
                                >
                                  启用
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteProfile(p)}
                                className="apple-icon-btn !w-7 !h-7 text-[#86868b] hover:!text-[#D70015] active:scale-[0.95]"
                                aria-label={`删除接口 ${p.name}`}
                                title="删除此接口"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-[#F5F5F7] text-[12px] text-[#6e6e73] leading-relaxed">
                      还没有保存的接口。可以在下方填写并保存多套配置（如 Gemini、DeepSeek、中转站），之后随时一键切换。
                    </div>
                  )}
                </div>

                {/* Editor for selected / new profile */}
                <div className="pt-1 space-y-4 border-t border-black/[0.06]">
                  <div className="pt-3 flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#1d1d1f]">
                      {editingId && profiles.some((p) => p.id === editingId)
                        ? "编辑当前选中的接口"
                        : "新建接口配置"}
                    </span>
                    {editingId && profiles.some((p) => p.id === editingId) && (
                      <button
                        type="button"
                        onClick={() => handleNewProfile()}
                        className="text-[12px] text-[#0071E3] hover:underline"
                      >
                        改为新建
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">配置名称</label>
                      <input
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        placeholder={suggestProfileName(draft.provider, draft.baseUrl)}
                        maxLength={36}
                        className="apple-input"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">接口格式</label>
                      <select
                        value={draft.provider}
                        onChange={(e) =>
                          setDraft({ ...draft, provider: e.target.value as AISettings["provider"] })
                        }
                        className="apple-input"
                      >
                        <option value="openai-compatible">OpenAI 兼容接口</option>
                        <option value="gemini">Google Gemini 原生接口</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[12px] font-medium text-[#6e6e73] mb-2 block">快速预设</label>
                    <div className="flex flex-wrap gap-2">
                      {PRESETS.map((p) => {
                        const isActive =
                          draft.provider === p.provider && draft.baseUrl === p.baseUrl;
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              setDraft((d) => ({
                                ...d,
                                provider: p.provider,
                                baseUrl: p.baseUrl,
                                model: p.model,
                                lookupEngine: "http-api",
                                chatEngine: "http-api",
                              }))
                            }
                            className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors ${
                              isActive
                                ? "bg-[#0071E3]/12 text-[#0071E3]"
                                : "bg-[#F2F2F5] text-[#3a3a3e] hover:bg-[#E8E8ED]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">API Key</label>
                    <div className="relative">
                      <input
                        type={showKey ? "text" : "password"}
                        value={draft.apiKey}
                        onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                        placeholder="粘贴此接口对应的 API Key"
                        autoComplete="off"
                        spellCheck={false}
                        className="apple-input !pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 apple-icon-btn !w-7 !h-7"
                        aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                      >
                        {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-[11.5px] text-[#86868b] mt-1.5">
                      {cloudSyncSignedIn
                        ? "已登录：接口档案与 Key 会同步到你的账号，换域名或换设备登录后自动恢复，仅你的账号可读写。"
                        : "未登录：接口档案与 Key 仅保存在当前浏览器，不会上传到云端。登录后可随账号同步。"}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">Base URL</label>
                      <input
                        value={draft.baseUrl}
                        onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                        placeholder="https://..."
                        autoComplete="off"
                        spellCheck={false}
                        className="apple-input"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">模型</label>
                      <input
                        value={draft.model}
                        onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                        placeholder="模型名称"
                        autoComplete="off"
                        spellCheck={false}
                        className="apple-input"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleTestApi}
                      disabled={testingApi || !draft.apiKey.trim()}
                      className="apple-btn"
                    >
                      {testingApi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      测试连接
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveProfileForm(false, false)}
                      className="apple-btn"
                    >
                      仅保存到列表
                    </button>
                    {apiTestResult && (
                      <span
                        role={apiTestResult.ok ? "status" : "alert"}
                        className={`text-[12px] ${
                          apiTestResult.ok ? "text-[#0071E3]" : "text-[#D70015]"
                        }`}
                      >
                        {apiTestResult.text}
                      </span>
                    )}
                    {inlineSavedText && !apiTestResult && (
                      <span className="text-[12px] text-[#0071E3]">{inlineSavedText}</span>
                    )}
                  </div>

                  {cliAvailable !== false && (
                    <div className="pt-2 border-t border-black/[0.06]">
                      <button
                        type="button"
                        onClick={() => setShowAdvanced((v) => !v)}
                        className="flex items-center justify-between w-full text-[12.5px] font-medium text-[#3a3a3e] py-1"
                      >
                        <span>分别设置调用方式</span>
                        {showAdvanced ? (
                          <ChevronUp className="w-4 h-4 text-[#86868b]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#86868b]" />
                        )}
                      </button>
                      {showAdvanced && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                          <div className="rounded-xl bg-[#F5F5F7] p-3 space-y-2">
                            <div className="text-[12px] text-[#3a3a3e] font-medium">伴读与讲解</div>
                            <div className="apple-segmented w-full flex">
                              <button
                                type="button"
                                className="flex-1"
                                data-active={(draft.chatEngine || "http-api") === "http-api"}
                                onClick={() => setEngine("chatEngine", "http-api")}
                              >
                                API
                              </button>
                              <button
                                type="button"
                                className="flex-1"
                                data-active={draft.chatEngine === "local-cli"}
                                onClick={() => setEngine("chatEngine", "local-cli")}
                              >
                                本地 CLI
                              </button>
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#F5F5F7] p-3 space-y-2">
                            <div className="text-[12px] text-[#3a3a3e] font-medium">划词查词</div>
                            <div className="apple-segmented w-full flex">
                              <button
                                type="button"
                                className="flex-1"
                                data-active={(draft.lookupEngine || "http-api") === "http-api"}
                                onClick={() => setEngine("lookupEngine", "http-api")}
                              >
                                API
                              </button>
                              <button
                                type="button"
                                className="flex-1"
                                data-active={draft.lookupEngine === "local-cli"}
                                onClick={() => setEngine("lookupEngine", "local-cli")}
                              >
                                本地 CLI
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === "cli" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] text-[#6e6e73]">
                    调用这台电脑上已登录的 AI 命令行工具，仅在本地运行版可用。
                  </p>
                  <button type="button" onClick={scanLocalCLIs} disabled={scanningCLIs} className="apple-btn !py-1 !px-3 !text-[11.5px] shrink-0">
                    <RefreshCw className={`w-3 h-3 ${scanningCLIs ? "animate-spin" : ""}`} />
                    扫描
                  </button>
                </div>

                {cliAvailable === false && (
                  <div className="rounded-xl bg-[#F5F5F7] p-3.5 text-[12.5px] text-[#3a3a3e] space-y-2">
                    <p>当前是网页部署环境，无法调用你电脑上的本地 CLI。</p>
                    {(draft.chatEngine === "local-cli" || draft.lookupEngine === "local-cli") && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((d) => ({ ...d, chatEngine: "http-api", lookupEngine: "http-api" }))
                        }
                        className="apple-btn-primary !py-1.5 !text-[12px]"
                      >
                        切换回 API 调用
                      </button>
                    )}
                  </div>
                )}

                {cliAvailable !== false && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {detectedCLIs.map((cli) => {
                        const selected = draft.cliTool === cli.tool;
                        return (
                          <button
                            key={cli.tool}
                            type="button"
                            onClick={() => setDraft((d) => ({ ...d, cliTool: cli.tool }))}
                            className={`text-left p-3 rounded-xl border transition-all ${
                              selected
                                ? "border-[#0071E3] bg-[#0071E3]/[0.04]"
                                : "border-black/10 hover:border-black/20 bg-white"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[12.5px] text-[#1d1d1f]">{cli.label}</span>
                              <span className="text-[11px] text-[#86868b]">
                                {cli.installed ? "已安装" : "未检测到"}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#86868b] mt-1 truncate">
                              {cli.installed ? cli.version || cli.resolvedPath : cli.installHint}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[12px] font-medium text-[#3a3a3e]">模型（可选）</label>
                        <input
                          value={draft.cliModel || ""}
                          onChange={(e) => setDraft({ ...draft, cliModel: e.target.value })}
                          placeholder="留空使用默认模型"
                          spellCheck={false}
                          className="apple-input mt-1.5"
                        />
                      </div>
                      <div>
                        <label className="text-[12px] font-medium text-[#3a3a3e]">自定义命令（可选）</label>
                        <input
                          value={draft.cliCustomCommand || ""}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              cliCustomCommand: e.target.value,
                              cliTool: e.target.value.trim() ? ("custom" as LocalCLITool) : draft.cliTool,
                            })
                          }
                          placeholder="留空自动检测"
                          spellCheck={false}
                          className="apple-input mt-1.5"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F5F5F7] p-3.5 space-y-2">
                      <label className="flex items-center gap-2 text-[12.5px] text-[#3a3a3e] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(draft.cliAllowWorkspaceRead)}
                          onChange={(e) =>
                            setDraft({ ...draft, cliAllowWorkspaceRead: e.target.checked })
                          }
                          className="accent-[#0071E3]"
                        />
                        允许 CLI 只读访问本地学习文件夹
                      </label>
                      {draft.cliAllowWorkspaceRead && (
                        <div className="flex items-center gap-2 pl-5">
                          <FolderOpen className="w-3.5 h-3.5 text-[#86868b] shrink-0" />
                          <input
                            value={draft.cliWorkspaceDir || ""}
                            onChange={(e) =>
                              setDraft({ ...draft, cliWorkspaceDir: e.target.value })
                            }
                            spellCheck={false}
                            className="apple-input !py-1.5"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" onClick={handleTestCLI} disabled={testingCLI} className="apple-btn">
                        {testingCLI ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3 fill-current" />
                        )}
                        测试 CLI
                      </button>
                      {testResult && (
                        <span
                          role={testResult.ok ? "status" : "alert"}
                          className={`text-[12px] ${testResult.ok ? "text-[#0071E3]" : "text-[#D70015]"}`}
                        >
                          {testResult.text}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeSection === "backup" && (
              <div className="space-y-4">
                <p className="text-[12.5px] text-[#6e6e73] leading-relaxed">
                  导出学习笔记为 Markdown、Anki TSV 词卡，或备份/恢复完整 JSON 数据。备份文件不会包含你的 API Key。
                </p>
                {fullState.documents.some((d) => d.bodyDeferred) && (
                  <div className="rounded-xl bg-[#F5F5F7] border border-black/[0.07] px-3.5 py-2.5 text-[12px] text-[#3a3a3e] leading-relaxed tabular-nums">
                    提示：当前有 {fullState.documents.filter((d) => d.bodyDeferred).length} 本云端书籍正文尚未在本次会话打开，JSON 备份将保留其目录、进度、生词与划线，如需导出完整正文请先在阅读器中打开该书。
                  </div>
                )}
                <div className="flex flex-wrap gap-2.5">
                  <button type="button" onClick={exportObsidianVault} className="apple-btn-primary !text-[12.5px]">
                    <Download className="w-3.5 h-3.5" /> 导出 Obsidian 整库 (.zip)
                  </button>
                  <button type="button" onClick={exportWeeklyDigest} className="apple-btn">
                    <Download className="w-3.5 h-3.5" /> 导出本周精读复盘 (.md)
                  </button>
                  <button type="button" onClick={exportMarkdown} className="apple-btn">
                    <Download className="w-3.5 h-3.5" /> 导出 Markdown
                  </button>
                  <button
                    type="button"
                    onClick={exportAnkiTsv}
                    disabled={fullState.vocabCards.length === 0}
                    className="apple-btn tabular-nums"
                  >
                    <Download className="w-3.5 h-3.5" /> 导出 Anki TSV（{fullState.vocabCards.length} 词）
                  </button>
                  <button type="button" onClick={exportJson} className="apple-btn">
                    <Download className="w-3.5 h-3.5" /> 导出 JSON 备份
                  </button>
                  {onImportBackup && (
                    <>
                      <input
                        ref={backupInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={handleImportBackupFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => backupInputRef.current?.click()}
                        className="apple-btn"
                      >
                        <Upload className="w-3.5 h-3.5" /> 导入 JSON 备份（合并）
                      </button>
                    </>
                  )}
                </div>
                {importFeedback && (
                  <div
                    role={importFeedback.ok ? "status" : "alert"}
                    className={importFeedback.ok
                      ? "rounded-xl px-3.5 py-2.5 text-[12px] bg-[#0071E3]/[0.06] text-[#0071E3]"
                      : "apple-alert-error text-[12px]"}
                  >
                    {importFeedback.text}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-black/[0.06] flex items-center justify-between shrink-0 bg-white">
            <span className="text-[11.5px] text-[#86868b] truncate mr-3">
              {activeProfile
                ? `当前使用：${activeProfile.name}`
                : draft.apiKey.trim()
                ? "当前使用：自定义 API"
                : draft.chatEngine === "local-cli" && cliAvailable
                ? "使用本地命令行工具"
                : "未配置 API Key · 离线词典可用"}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={onClose} className="apple-btn">
                取消
              </button>
              <button type="button" onClick={handleBottomSave} className="apple-btn-primary">
                {saved && <Check className="w-3.5 h-3.5" />}
                {saved ? "已保存" : activeSection === "api" ? "保存并使用" : "保存"}
              </button>
            </div>
          </div>
        </div>
      </div>
      {confirmDialog}
    </>
  );
}
