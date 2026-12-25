"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Download,
  Sparkles,
  Check,
  Terminal,
  Globe,
  RefreshCw,
  Loader2,
  FolderOpen,
  Play,
} from "lucide-react";
import type { AISettings, EngineMode, KnowledgeState, LocalCLITool } from "@/lib/types";
import type { DetectedCLI } from "@/lib/local-cli";

interface SettingsModalProps {
  settings: AISettings;
  fullState: KnowledgeState;
  onSaveSettings: (settings: AISettings) => void;
  onClose: () => void;
}

const PRESETS: { label: string; provider: AISettings["provider"]; baseUrl: string; model: string }[] = [
  {
    label: "Gemini (官方 API)",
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
];

export function SettingsModal({
  settings,
  fullState,
  onSaveSettings,
  onClose,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AISettings>({
    ...settings,
    lookupEngine: settings.lookupEngine || "http-api",
    chatEngine: settings.chatEngine || "http-api",
    cliTool: settings.cliTool || "claude",
    cliCustomCommand: settings.cliCustomCommand || "",
    cliModel: settings.cliModel || "",
    cliAllowWorkspaceRead: Boolean(settings.cliAllowWorkspaceRead),
    cliWorkspaceDir: settings.cliWorkspaceDir || "",
  });
  const [activeSection, setActiveSection] = useState<"cli" | "api" | "backup">("cli");
  const [detectedCLIs, setDetectedCLIs] = useState<DetectedCLI[]>([]);
  const [scanningCLIs, setScanningCLIs] = useState(false);
  const [testingCLI, setTestingCLI] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const scanLocalCLIs = async () => {
    setScanningCLIs(true);
    try {
      const res = await fetch("/api/cli-status");
      const data = await res.json();
      if (Array.isArray(data.clis)) setDetectedCLIs(data.clis);
    } finally {
      setScanningCLIs(false);
    }
  };

  useEffect(() => {
    scanLocalCLIs();
  }, []);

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
          text: `连通成功 (${(data.elapsedMs / 1000).toFixed(1)}s)：${data.reply}`,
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

  const handleSave = () => {
    onSaveSettings(draft);
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 500);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(fullState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lexitrace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportMarkdown = () => {
    const lines: string[] = [
      `# LexiTrace (词迹) 知识库导出 (${new Date().toISOString().slice(0, 10)})`,
      "",
      "## 单词本",
      ...fullState.vocabCards.map((v) => `- **${v.word}** ${v.phonetic || ""} — ${v.meaning}`),
      "",
      "## 长难句库",
      ...fullState.highlights
        .filter((h) => h.type === "sentence")
        .map(
          (s) =>
            `- ${s.selectedText}\n  - 译文：${s.translation || ""}\n  - 解析：${s.grammarNote || ""}`
        ),
      "",
      "## 查词历史",
      ...(fullState.lookupHistory || []).map(
        (l) => `- **${l.selectedText}** (${l.pos || ""}) — ${l.translation}`
      ),
      "",
      "## AI 概念库",
      ...fullState.concepts.map((c) => `- **${c.title}**：${c.summary}`),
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
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl border border-stone-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-semibold text-base text-stone-900">
            <Sparkles className="w-4 h-4 text-amber-500" />
            AI 引擎配置（支持本地 CLI 订阅额度 + HTTP API）
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5 text-sm">
          {/* Dual-Engine Routing Card */}
          <div className="rounded-xl bg-stone-50 border border-stone-200/80 p-4 space-y-3">
            <div className="text-xs font-semibold text-stone-800">
              分场景引擎路由（可全走本地 CLI 用订阅额度，或划词用极速 API + 伴读用 CLI）
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Right AI Chat / Guide / Summary */}
              <div className="bg-white rounded-xl border border-stone-200 p-3 space-y-2">
                <div className="text-xs font-medium text-stone-700">
                  右侧 AI 伴读 / 双语讲解 / 提炼总结
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setEngine("chatEngine", "local-cli")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 border ${
                      draft.chatEngine === "local-cli"
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-stone-50 text-stone-600 border-stone-200"
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" /> 本地 CLI
                  </button>
                  <button
                    onClick={() => setEngine("chatEngine", "http-api")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 border ${
                      draft.chatEngine === "http-api"
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-stone-50 text-stone-600 border-stone-200"
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" /> HTTP API
                  </button>
                </div>
              </div>

              {/* Selection Lookup */}
              <div className="bg-white rounded-xl border border-stone-200 p-3 space-y-2">
                <div className="text-xs font-medium text-stone-700">
                  划词查词 / 长难句翻译
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => setEngine("lookupEngine", "http-api")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 border ${
                      draft.lookupEngine === "http-api"
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-stone-50 text-stone-600 border-stone-200"
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" /> HTTP API (快)
                  </button>
                  <button
                    onClick={() => setEngine("lookupEngine", "local-cli")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 border ${
                      draft.lookupEngine === "local-cli"
                        ? "bg-stone-900 text-white border-stone-900"
                        : "bg-stone-50 text-stone-600 border-stone-200"
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" /> 本地 CLI
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="flex items-center gap-4 border-b border-stone-200">
            <button
              onClick={() => setActiveSection("cli")}
              className={`pb-2.5 text-xs font-semibold relative flex items-center gap-1.5 ${
                activeSection === "cli" ? "text-stone-950" : "text-stone-400"
              }`}
            >
              <Terminal className="w-3.5 h-3.5" /> 本地 CLI 配置（订阅额度）
              {activeSection === "cli" && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400 rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveSection("api")}
              className={`pb-2.5 text-xs font-semibold relative flex items-center gap-1.5 ${
                activeSection === "api" ? "text-stone-950" : "text-stone-400"
              }`}
            >
              <Globe className="w-3.5 h-3.5" /> HTTP API 配置
              {activeSection === "api" && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400 rounded-full" />
              )}
            </button>
            <button
              onClick={() => setActiveSection("backup")}
              className={`pb-2.5 text-xs font-semibold relative flex items-center gap-1.5 ${
                activeSection === "backup" ? "text-stone-950" : "text-stone-400"
              }`}
            >
              <Download className="w-3.5 h-3.5" /> 导出与备份
              {activeSection === "backup" && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400 rounded-full" />
              )}
            </button>
          </div>

          {/* Tab 1: Local CLI */}
          {activeSection === "cli" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-stone-500">
                  自动检测你 Mac 上已安装的本地 AI CLI（直接复用已登录订阅额度）：
                </span>
                <button
                  onClick={scanLocalCLIs}
                  disabled={scanningCLIs}
                  className="inline-flex items-center gap-1 text-xs text-stone-600 hover:text-stone-900"
                >
                  <RefreshCw className={`w-3 h-3 ${scanningCLIs ? "animate-spin" : ""}`} />
                  重新扫描
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {detectedCLIs.map((cli) => {
                  const selected = draft.cliTool === cli.tool;
                  return (
                    <button
                      key={cli.tool}
                      onClick={() => setDraft((d) => ({ ...d, cliTool: cli.tool }))}
                      className={`text-left p-3 rounded-xl border transition-all ${
                        selected
                          ? "border-stone-900 bg-stone-900/5 ring-1 ring-stone-900"
                          : "border-stone-200 hover:border-stone-300 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-stone-900">{cli.label}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                            cli.installed
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-100 text-stone-500"
                          }`}
                        >
                          {cli.installed ? "已安装" : "未检测到"}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 mt-1 truncate">
                        {cli.installed
                          ? cli.version || cli.resolvedPath
                          : `安装：${cli.installHint}`}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom command & optional model */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-stone-700">
                    可选：指定 CLI 模型（留空用默认订阅模型）
                  </label>
                  <input
                    value={draft.cliModel || ""}
                    onChange={(e) => setDraft({ ...draft, cliModel: e.target.value })}
                    placeholder="例如 sonnet / haiku / o3 / gemini-2.5-pro"
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-stone-700">
                    可选：自定义命令路径（或切换到自定义模式）
                  </label>
                  <div className="flex gap-1.5 mt-1">
                    <input
                      value={draft.cliCustomCommand || ""}
                      onChange={(e) => setDraft({ ...draft, cliCustomCommand: e.target.value })}
                      placeholder="留空自动查找，或填绝对路径"
                      className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-xs"
                    />
                    <button
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          cliTool: d.cliTool === "custom" ? "claude" : ("custom" as LocalCLITool),
                        }))
                      }
                      className={`px-2.5 rounded-xl border text-[11px] font-medium shrink-0 ${
                        draft.cliTool === "custom"
                          ? "bg-stone-900 text-white border-stone-900"
                          : "bg-stone-50 text-stone-600 border-stone-200"
                      }`}
                    >
                      自定义
                    </button>
                  </div>
                </div>
              </div>

              {/* Workspace Read Permission for Agentic Companion */}
              <div className="rounded-xl border border-stone-200 p-3.5 space-y-2 bg-stone-50/50">
                <label className="flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.cliAllowWorkspaceRead)}
                    onChange={(e) =>
                      setDraft({ ...draft, cliAllowWorkspaceRead: e.target.checked })
                    }
                    className="rounded border-stone-300"
                  />
                  允许伴读 CLI 只读访问本地学习目录（可跨文章读取其他 Markdown / PDF 联合解答）
                </label>
                {draft.cliAllowWorkspaceRead && (
                  <div className="flex items-center gap-2 pl-5">
                    <FolderOpen className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    <input
                      value={draft.cliWorkspaceDir || ""}
                      onChange={(e) => setDraft({ ...draft, cliWorkspaceDir: e.target.value })}
                      className="flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Live Test Button */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleTestCLI}
                  disabled={testingCLI}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-medium disabled:opacity-60"
                >
                  {testingCLI ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  测试当前 CLI ({draft.cliTool}) 连通性
                </button>
                <span className="text-[11px] text-stone-400">
                  会发送一句极短测试消息，确认本机已登录并可正常响应
                </span>
              </div>

              {testResult && (
                <div
                  className={`p-3 rounded-xl text-xs leading-relaxed ${
                    testResult.ok
                      ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
                      : "bg-red-50 border border-red-200 text-red-800"
                  }`}
                >
                  {testResult.text}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: HTTP API */}
          {activeSection === "api" && (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-medium text-stone-500 mb-2">
                  快速预设（支持任意 OpenAI 兼容中转站）
                </div>
                <div className="flex flex-wrap gap-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          provider: p.provider,
                          baseUrl: p.baseUrl,
                          model: p.model,
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-medium text-stone-800"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-stone-700">接口格式</label>
                  <select
                    value={draft.provider}
                    onChange={(e) =>
                      setDraft({ ...draft, provider: e.target.value as AISettings["provider"] })
                    }
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                  >
                    <option value="openai-compatible">
                      OpenAI 兼容格式 (OpenAI / DeepSeek / 中转站)
                    </option>
                    <option value="gemini">Google Gemini 原生格式</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-stone-700">API Key</label>
                  <input
                    type="password"
                    value={draft.apiKey}
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                    placeholder="sk-... 或 AIza..."
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-stone-700">Base URL</label>
                    <input
                      value={draft.baseUrl}
                      onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-700">模型名称</label>
                    <input
                      value={draft.model}
                      onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: Backup */}
          {activeSection === "backup" && (
            <div className="space-y-3">
              <p className="text-xs text-stone-500 leading-relaxed">
                登录 Supabase 后，知识库内容会实时同步至云端（按账号 RLS 隔离）；未登录时保存在本地{" "}
                <code>data/knowledge-db.json</code>。AI API Key 与本地 CLI 配置始终仅保留在当前设备的{" "}
                <code>data/local-settings.json</code>。你也可以随时导出 Markdown 或全量 JSON。
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={exportMarkdown}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-medium hover:bg-stone-50"
                >
                  <Download className="w-3.5 h-3.5" /> 导出 Markdown 笔记（含查词历史）
                </button>
                <button
                  onClick={exportJson}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-medium hover:bg-stone-50"
                >
                  <Download className="w-3.5 h-3.5" /> 导出全量 JSON 备份
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-stone-100 flex justify-end gap-2 shrink-0 bg-stone-50/50">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-600"
          >
            关闭
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 inline-flex items-center gap-1.5"
          >
            {saved && <Check className="w-3.5 h-3.5 text-emerald-400" />}
            {saved ? "已保存" : "保存配置"}
          </button>
        </div>
      </div>
    </div>
  );
}
