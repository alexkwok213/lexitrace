"use client";

import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useConfirm } from "./ConfirmDialog";
import {
  Send,
  Square,
  Copy,
  Check,
  RotateCw,
  BookmarkPlus,
  Volume2,
  Wand2,
  Plus,
  Trash2,
  X,
  MessageSquarePlus,
  Maximize2,
  Minimize2,
  ChevronDown,
  Loader2,
  Sparkles,
  Settings2,
} from "lucide-react";
import {
  BUILTIN_READING_SKILLS,
  SKILL_CATEGORIES,
  type ReadingSkill,
  type SkillCategory,
} from "@/lib/reading-skills";
import { buildViewportAwareDocContext } from "@/lib/ai-context";
import type {
  AIProviderProfile,
  AIProfilesStore,
  AISettings,
  ChatMessage,
  CustomReadingSkill,
  DocumentItem,
  HighlightItem,
} from "@/lib/types";
import {
  AI_PROFILES_CHANGED_EVENT,
  loadAIProfilesStore,
  requestActivateAIProfile,
} from "@/lib/ai-profiles";

interface AICompanionSidebarProps {
  activeDoc: DocumentItem;
  focusParagraphIndex?: number;
  region?: string;
  pdfPage?: { number: number; text: string };
  highlights?: HighlightItem[];
  chatMessages: ChatMessage[];
  settings: AISettings;
  customSkills: CustomReadingSkill[];
  chatQuote: string | null;
  onClearQuote: () => void;
  onReplaceChat: (docId: string, messages: ChatMessage[]) => void;
  onSaveSingleMessageAsNote: (docTitle: string, message: ChatMessage) => void;
  onApplyAISummary: (
    docId: string,
    payload: {
      summary: string;
      noteTitle: string;
      noteParagraphs: string[];
      cues?: { question: string; answer: string }[];
      concept?: { title: string; englishTerm?: string; summary: string; example?: string };
    }
  ) => void;
  onAddCustomSkill: (skill: CustomReadingSkill) => void;
  onDeleteCustomSkill: (id: string) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
  onCloseMobile?: () => void;
  /** Optional segmented switcher rendered inside the shared 52px header. */
  headerTabs?: React.ReactNode;
  /** When provided, replaces the chat body while keeping the resizable sidebar & header mounted. */
  altContent?: React.ReactNode;
  /** Hide chat-only toolbar buttons when another tab (e.g. 词句) is active. */
  showChatActions?: boolean;
}

function cleanEngineLabel(engine?: string): string | undefined {
  if (!engine || /demo|mock/i.test(engine)) return undefined;
  return engine.replace("local-cli:", "CLI · ").replace("openai-compatible:", "").replace("gemini:", "");
}

function formatDuration(ms?: number): string | null {
  if (!ms || ms < 800) return null;
  const secs = Math.max(1, Math.round(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

function speakText(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const clean = text.replace(/[#*`>_]/g, " ");
  const u = new SpeechSynthesisUtterance(clean.slice(0, 600));
  u.lang = /[\u4e00-\u9fff]/.test(clean) ? "zh-CN" : "en-US";
  window.speechSynthesis.speak(u);
}

const FEATURED_SKILL_IDS = [
  "skill-summarize",
  "skill-explain",
  "skill-long-sentences",
  "skill-collocations",
];

const STARTER_QUESTIONS = [
  "这篇文章的核心观点是什么？",
  "帮我解释文中的关键术语",
  "有哪些值得积累的英文表达？",
];

export function AICompanionSidebar({
  activeDoc,
  focusParagraphIndex,
  region,
  pdfPage,
  highlights,
  chatMessages,
  settings,
  customSkills,
  chatQuote,
  onClearQuote,
  onReplaceChat,
  onSaveSingleMessageAsNote,
  onApplyAISummary,
  onAddCustomSkill,
  onDeleteCustomSkill,
  onOpenSettings,
  onNotify,
  onCloseMobile,
  headerTabs,
  altContent,
  showChatActions = true,
}: AICompanionSidebarProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [width, setWidth] = useState(360);
  const [isWide, setIsWide] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const draggingRef = useRef(false);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("lexitrace.aiWidth"));
      if (saved >= 320 && saved <= 640) {
        setWidth(saved);
        setIsWide(saved >= 500);
      }
    } catch {
      // ignore
    }
  }, []);

  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingEngine, setStreamingEngine] = useState<string | undefined>(undefined);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [summarizing, setSummarizing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<{ message: string; code?: string } | null>(null);

  const [showSkillsMenu, setShowSkillsMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [profilesStore, setProfilesStore] = useState<AIProfilesStore>({
    activeId: null,
    profiles: [],
  });
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setProfilesStore(loadAIProfilesStore(settings));
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<AIProfilesStore>).detail;
      setProfilesStore(detail && Array.isArray(detail.profiles) ? detail : loadAIProfilesStore());
    };
    window.addEventListener(AI_PROFILES_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_PROFILES_CHANGED_EVENT, onChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!showProfileMenu) return;
    const onDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setShowProfileMenu(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [showProfileMenu]);
  const [activeSkillCat, setActiveSkillCat] = useState<SkillCategory>("overview");
  const [showNewSkillForm, setShowNewSkillForm] = useState(false);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillDesc, setNewSkillDesc] = useState("");
  const [newSkillPrompt, setNewSkillPrompt] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const skillsMenuRef = useRef<HTMLDivElement>(null);

  const aiConfigured =
    settings.chatEngine === "local-cli" || Boolean(settings.apiKey?.trim());

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatMessages.length, chatLoading, streamingContent.length]);

  useEffect(() => {
    setInlineError(null);
    setStreamingContent("");
  }, [activeDoc.id]);

  useEffect(() => {
    if (!chatLoading) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [chatLoading]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      e.preventDefault();
      const next = Math.min(640, Math.max(320, window.innerWidth - e.clientX));
      setWidth(next);
      setIsWide(next >= 500);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      setIsDragging(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try {
        window.localStorage.setItem("lexitrace.aiWidth", String(width));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [width]);

  useEffect(() => {
    if (!showSkillsMenu) return;
    const onDown = (e: MouseEvent) => {
      if (skillsMenuRef.current && !skillsMenuRef.current.contains(e.target as Node)) {
        setShowSkillsMenu(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [showSkillsMenu]);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setChatLoading(false);
  };

  const runChatRequest = async (historyToSend: ChatMessage[], quote?: string, image?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setInlineError(null);
    setChatLoading(true);
    setStreamingContent("");
    setStreamingEngine(undefined);
    const started = Date.now();

    let accText = "";
    let engineUsed: string | undefined;

    try {
      const res = await fetch("/api/ai/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          docTitle: activeDoc.title,
          docContent: (pdfPage
            ? `【原版 PDF 第 ${pdfPage.number} 页文字层，公式和表格可能不完整】\n${pdfPage.text.slice(0, 4800)}\n\n`
            : "") + buildViewportAwareDocContext({
            doc: activeDoc,
            focusParagraphIndex,
            highlights,
            maxChars: pdfPage ? 4600 : 9500,
          }),
          messages: historyToSend,
          quote,
          image,
          settings,
        }),
      });

      if (!res.ok || !res.body) {
        const raw = await res.text().catch(() => "");
        let msg = `请求失败 (${res.status})`;
        let code: string | undefined;
        try {
          const parsed = JSON.parse(raw) as { error?: string; code?: string };
          if (parsed.error) msg = parsed.error;
          code = parsed.code;
        } catch {
          if (raw && raw.length < 300) msg = raw;
        }
        if (/AI_NOT_CONFIGURED/i.test(code || "") || /未配置|API Key|API key/i.test(msg)) {
          setInlineError({ code: code || "AI_NOT_CONFIGURED", message: msg });
          return;
        }
        throw Object.assign(new Error(msg), { code });
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const streamErrorRef: { current: { message: string } | null } = { current: null };

      const handleBlock = (block: string) => {
        const dataLines = block
          .split("\n")
          .filter((l) => l.trimStart().startsWith("data:"))
          .map((l) => l.replace(/^\s*data:\s?/, ""));
        if (dataLines.length === 0) return;
        const payloadStr = dataLines.join("\n").trim();
        if (!payloadStr || payloadStr === "[DONE]") return;
        try {
          const evt = JSON.parse(payloadStr) as {
            type: string;
            text?: string;
            engineUsed?: string;
            message?: string;
          };
          if (evt.type === "meta" && evt.engineUsed) {
            engineUsed = cleanEngineLabel(evt.engineUsed);
            setStreamingEngine(engineUsed);
          } else if (evt.type === "delta" && evt.text) {
            accText += evt.text;
            setStreamingContent(accText);
          } else if (evt.type === "error") {
            streamErrorRef.current = { message: evt.message || "生成失败" };
          }
        } catch {
          // ignore partial/non-JSON lines
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";
        for (const block of blocks) {
          handleBlock(block);
          if (streamErrorRef.current) break;
        }
        if (streamErrorRef.current) {
          try {
            await reader.cancel();
          } catch {
            // ignore
          }
          break;
        }
      }
      if (!streamErrorRef.current && buffer.trim()) handleBlock(buffer);
      const streamErr: { message: string } | null = streamErrorRef.current;
      if (streamErr) throw new Error(streamErr.message);

      if (!accText.trim()) {
        setInlineError({ message: "没有收到有效回复，请重试。" });
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: "assistant",
        content: accText.trim(),
        elapsedMs: Date.now() - started,
        engineUsed,
        createdAt: new Date().toISOString(),
      };
      onReplaceChat(activeDoc.id, [...historyToSend, assistantMsg]);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        if (accText.trim()) {
          onReplaceChat(activeDoc.id, [
            ...historyToSend,
            {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              role: "assistant",
              content: accText.trim(),
              elapsedMs: Date.now() - started,
              engineUsed,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        return;
      }
      const msg = err instanceof Error ? err.message : "连接中断，请重试";
      setInlineError({ message: msg });
    } finally {
      abortRef.current = null;
      setChatLoading(false);
      setStreamingContent("");
      setStreamingEngine(undefined);
    }
  };

  const handleSend = async (customPrompt?: string, skillName?: string) => {
    const text = (customPrompt ?? chatInput).trim() || (region ? "请结合上下文讲解框选内容，解释图中符号及其含义。" : "");
    if (!text || chatLoading) return;

    if (!aiConfigured) {
      setInlineError({ code: "AI_NOT_CONFIGURED", message: "连接 AI 服务后即可开始对话。" });
      return;
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      role: "user",
      content: text,
      quote: chatQuote || undefined,
      skillName,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...chatMessages, userMsg];
    onReplaceChat(activeDoc.id, nextMessages);
    if (!customPrompt) setChatInput("");
    onClearQuote();
    setShowSkillsMenu(false);

    await runChatRequest(nextMessages, userMsg.quote, region);
  };

  const handleRegenerate = async (assistantIndex: number) => {
    if (chatLoading || !aiConfigured) return;
    const trimmed = chatMessages.slice(0, assistantIndex);
    if (trimmed.length === 0) return;
    const lastUser = [...trimmed].reverse().find((m) => m.role === "user");
    onReplaceChat(activeDoc.id, trimmed);
    await runChatRequest(trimmed, lastUser?.quote);
  };

  const handleSummarizeToKnowledge = async () => {
    if (summarizing) return;
    if (!aiConfigured) {
      setInlineError({ code: "AI_NOT_CONFIGURED", message: "连接 AI 服务后即可生成全文总结。" });
      return;
    }
    setSummarizing(true);
    setInlineError(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "summarize",
          docTitle: activeDoc.title,
          docContent: buildViewportAwareDocContext({
            doc: activeDoc,
            focusParagraphIndex,
            highlights,
            maxChars: 5800,
          }),
          messages: chatMessages,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInlineError({
          code: data.code,
          message: data.error || "总结生成失败",
        });
        return;
      }
      onApplyAISummary(activeDoc.id, {
        summary: data.summary || "",
        noteTitle: data.noteTitle || activeDoc.title,
        noteParagraphs: Array.isArray(data.noteParagraphs) ? data.noteParagraphs : [data.summary],
        cues: Array.isArray(data.cues) ? data.cues : [],
        concept: data.concept,
      });
      onNotify("总结已保存到文库和笔记");
    } catch (err) {
      setInlineError({ message: err instanceof Error ? err.message : "总结失败" });
    } finally {
      setSummarizing(false);
    }
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify("复制失败");
    }
  };

  const engineLabel =
    settings.chatEngine === "local-cli"
      ? `CLI · ${settings.cliTool || "claude"}`
      : settings.apiKey?.trim()
      ? settings.model || "自定义模型"
      : "连接 AI";

  const featuredSkills = BUILTIN_READING_SKILLS.filter((s) =>
    FEATURED_SKILL_IDS.includes(s.id)
  );
  const isAIConfigError =
    inlineError?.code === "AI_NOT_CONFIGURED" ||
    Boolean(inlineError && /未配置|API Key|AI 服务/i.test(inlineError.message));

  return (
    <aside
      style={{ width }}
      className={`shrink-0 min-w-0 overflow-hidden bg-[#F5F5F7] max-w-full lg:max-w-[42vw] border-l border-black/[0.06] flex flex-col h-full relative ${
        isDragging ? "select-none" : "select-text"
      }`}
    >
      {isDragging && <div className="fixed inset-0 z-50 cursor-col-resize select-none" />}

      {/* Desktop resize handle */}
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          window.getSelection()?.removeAllRanges();
          draggingRef.current = true;
          setIsDragging(true);
          document.body.style.cursor = "col-resize";
          document.body.style.userSelect = "none";
        }}
        onDoubleClick={() => {
          setWidth(360);
          setIsWide(false);
          try {
            window.localStorage.setItem("lexitrace.aiWidth", "360");
          } catch {
            // ignore
          }
        }}
        title="拖动调整宽度（双击恢复默认）"
        className="hidden lg:flex w-2.5 -left-1.5 cursor-col-resize absolute top-0 bottom-0 z-30 group items-center justify-center select-none"
      >
        <div
          className={`w-[2px] h-full transition-colors ${
            isDragging ? "bg-[#0071E3]" : "bg-transparent group-hover:bg-[#0071E3]/40"
          }`}
        />
      </div>

      {/* Header */}
      <div className="h-[52px] relative shrink-0 px-3.5 border-b border-black/[0.06] flex items-center justify-between gap-2 bg-[#F5F5F7]">
        <div className="flex items-center gap-2 min-w-0">
          {headerTabs ? (
            headerTabs
          ) : (
            <span className="text-[14px] font-semibold text-[#1d1d1f] tracking-[-0.01em]">伴读</span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {showChatActions && (
            <button
              type="button"
              onClick={async () => {
                if (chatMessages.length === 0) return;
                const ok = await confirm({
                  title: "开启新对话？",
                  message: "当前这篇文章的对话记录将被清空，已保存为笔记的内容不受影响。",
                  confirmLabel: "清空对话",
                });
                if (ok) {
                  stopGeneration();
                  setInlineError(null);
                  onReplaceChat(activeDoc.id, []);
                }
              }}
              className="apple-icon-btn !w-8 !h-8"
              title="新对话"
              aria-label="新对话"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const nextWide = !isWide;
              setIsWide(nextWide);
              setWidth(nextWide ? 540 : 400);
            }}
            className="hidden lg:inline-flex apple-icon-btn !w-8 !h-8"
            title={isWide ? "恢复默认宽度" : "加宽面板"}
            aria-label={isWide ? "恢复默认宽度" : "加宽面板"}
          >
            {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          {showChatActions && (
            <button
              type="button"
              onClick={handleSummarizeToKnowledge}
              disabled={summarizing}
              className="apple-btn !py-1 !px-2.5 !text-[12px] ml-1"
              title="总结全文并保存为笔记"
            >
              {summarizing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3 text-[#1d1d1f]" />
              )}
              总结
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden apple-icon-btn !w-8 !h-8 ml-0.5"
              aria-label="关闭面板"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {altContent && <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">{altContent}</div>}
      {/* Chat Stream */}
      <div className={altContent ? "hidden" : "flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-4 py-5 space-y-5"}>
        {chatMessages.length === 0 ? (
          <div className="pt-4 space-y-5">
            <div className="space-y-1.5">
              <h3 className="text-[15px] font-semibold text-[#1d1d1f]">针对这篇文章提问</h3>
              <p className="text-[12.5px] text-[#6e6e73] leading-relaxed">
                在正文中选中文字可以引用提问，也可以直接开始对话。
              </p>
            </div>

            {!aiConfigured && (
              <div className="p-3.5 rounded-2xl bg-white border border-black/[0.06] flex items-center justify-between gap-3">
                <span className="text-[12px] text-[#6e6e73]">连接 AI 后即可对话和总结</span>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="apple-btn-primary !py-1.5 !px-3 !text-[12px] shrink-0"
                >
                  去设置
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#86868b] px-0.5">试试这样问</div>
              <div className="space-y-2">
                {STARTER_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    disabled={chatLoading}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] text-[12.5px] text-[#1d1d1f] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 transition-all"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-medium text-[#86868b] px-0.5">常用技能</div>
              <div className="grid grid-cols-2 gap-2">
                {featuredSkills.map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => handleSend(sk.prompt, sk.name)}
                    disabled={chatLoading}
                    title={sk.shortDesc}
                    className="text-left px-3 py-2.5 rounded-xl bg-white border border-black/[0.06] hover:border-black/[0.14] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 transition-all"
                  >
                    <div className="text-[12.5px] font-medium text-[#1d1d1f]">{sk.name}</div>
                    <div className="text-[11px] text-[#86868b] mt-0.5 line-clamp-1">
                      {sk.shortDesc}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          chatMessages.map((msg, idx) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex justify-end min-w-0">
                  <div className="max-w-[88%] min-w-0 rounded-2xl rounded-br-md bg-[#1d1d1f] text-white px-3.5 py-2.5 text-[13px] leading-relaxed">
                    {msg.skillName && (
                      <div className="mb-1 text-[11px] font-medium text-white/80">
                        {msg.skillName}
                      </div>
                    )}
                    {msg.quote && (
                      <div className="mb-1.5 pl-2 border-l-2 border-white/45 text-[12px] text-white/85 line-clamp-3">
                        {msg.quote}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {msg.skillName ? msg.skillName : msg.content}
                    </div>
                  </div>
                </div>
              );
            }

            const dur = formatDuration(msg.elapsedMs);
            return (
              <div key={msg.id} className="space-y-1.5 min-w-0">
                {(dur || cleanEngineLabel(msg.engineUsed)) && (
                  <div className="text-[11px] text-[#86868b] flex items-center gap-1.5">
                    {dur && <span className="tabular-nums">{dur}</span>}
                    {dur && cleanEngineLabel(msg.engineUsed) && <span>·</span>}
                    {cleanEngineLabel(msg.engineUsed) && (
                      <span>{cleanEngineLabel(msg.engineUsed)}</span>
                    )}
                  </div>
                )}

                <div className="ai-markdown min-w-0 overflow-x-hidden text-[#1d1d1f] break-words [overflow-wrap:anywhere]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                </div>

                <div className="pt-1 flex items-center gap-0.5 text-[#86868b]">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg)}
                    className="apple-icon-btn !w-7 !h-7"
                    title="复制"
                    aria-label="复制回复"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRegenerate(idx)}
                    disabled={chatLoading || !aiConfigured}
                    className="apple-icon-btn !w-7 !h-7 disabled:opacity-30"
                    title="重新生成"
                    aria-label="重新生成回复"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveSingleMessageAsNote(activeDoc.title, msg);
                      setSavedMsgId(msg.id);
                      setTimeout(() => setSavedMsgId(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2 h-7 rounded-lg text-[11.5px] text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
                    title="保存到文库"
                  >
                    {savedMsgId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                        <span>已保存</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span>存笔记</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => speakText(msg.content)}
                    className="apple-icon-btn !w-7 !h-7"
                    title="朗读"
                    aria-label="朗读回复"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}

        {!chatLoading &&
          chatMessages.length > 0 &&
          chatMessages[chatMessages.length - 1].role === "user" && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-black/[0.06] text-[12px] text-[#6e6e73]">
              <span>上一条提问还没有回复</span>
              <button
                type="button"
                onClick={() =>
                  runChatRequest(
                    chatMessages,
                    chatMessages[chatMessages.length - 1].quote
                  )
                }
                className="text-[#0071E3] font-medium text-[12px]"
              >
                重试
              </button>
            </div>
          )}

        {chatLoading && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#86868b]">
              <div role="status" aria-live="polite" className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" aria-hidden="true" />
                <span className="tabular-nums">正在思考 · {elapsedSec}s</span>
              </div>
              <button
                type="button"
                onClick={stopGeneration}
                className="text-[11.5px] text-[#6e6e73] hover:text-[#1d1d1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1"
              >
                停止
              </button>
            </div>

            {streamingContent && (
              <div
                aria-live="polite"
                className="ai-markdown min-w-0 overflow-x-hidden text-[#1d1d1f] break-words [overflow-wrap:anywhere]"
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingContent}</ReactMarkdown>
              </div>
            )}
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Composer */}
      <div className={altContent ? "hidden" : "p-3 pt-2 bg-[#F5F5F7] border-t border-black/[0.06] relative"}>
        {inlineError && (
          <div className="mb-2 px-3 py-2.5 rounded-xl bg-white border border-black/[0.08] shadow-xs flex items-start justify-between gap-2">
            <p className="text-[12px] text-[#3a3a3e] leading-snug pt-0.5">{inlineError.message}</p>
            <div className="flex items-center gap-1 shrink-0">
              {isAIConfigError && (
                <button
                  type="button"
                  onClick={() => {
                    setInlineError(null);
                    onOpenSettings();
                  }}
                  className="text-[12px] font-medium text-[#0071E3] px-2 py-1 rounded-lg hover:bg-[#0071E3]/[0.08]"
                >
                  去设置
                </button>
              )}
              <button
                type="button"
                onClick={() => setInlineError(null)}
                className="apple-icon-btn !w-6 !h-6"
                aria-label="关闭提示"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {showSkillsMenu && (
          <div
            ref={skillsMenuRef}
            className="absolute bottom-full left-3 right-3 mb-2 apple-popover overflow-hidden z-40"
          >
            <div className="px-3 pt-3 pb-2 border-b border-black/[0.06] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#1d1d1f]">阅读技能</span>
                <button
                  type="button"
                  onClick={() => setShowSkillsMenu(false)}
                  className="apple-icon-btn !w-6 !h-6"
                  aria-label="关闭阅读技能菜单"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="apple-segmented w-full flex overflow-x-auto">
                {SKILL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className="flex-1 !py-1 !px-2 !text-[11.5px]"
                    data-active={activeSkillCat === cat.id}
                    onClick={() => setActiveSkillCat(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-2 max-h-64 overflow-y-auto space-y-1">
              {activeSkillCat === "custom" ? (
                <div className="space-y-1.5">
                  {customSkills.map((sk) => (
                    <div
                      key={sk.id}
                      className="flex items-center gap-1 rounded-xl hover:bg-black/[0.03] pr-1"
                    >
                      <button
                        type="button"
                        onClick={() => handleSend(sk.prompt, sk.name)}
                        className="flex-1 text-left px-2.5 py-2 min-w-0"
                      >
                        <div className="text-[12.5px] font-medium text-[#1d1d1f] truncate">
                          {sk.name}
                        </div>
                        <div className="text-[11px] text-[#86868b] truncate mt-0.5">
                          {sk.shortDesc}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomSkill(sk.id)}
                        className="apple-icon-btn !w-7 !h-7 hover:!text-[#D70015] active:scale-[0.95]"
                        aria-label="删除技能"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  {!showNewSkillForm ? (
                    <button
                      type="button"
                      onClick={() => setShowNewSkillForm(true)}
                      className="w-full py-2 rounded-xl border border-dashed border-black/15 text-[12px] text-[#6e6e73] hover:text-[#0071E3] hover:border-[#0071E3]/40 flex items-center justify-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> 新建技能
                    </button>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-[#F5F5F7] space-y-2 text-[12px]">
                      <input
                        value={newSkillName}
                        onChange={(e) => setNewSkillName(e.target.value)}
                        placeholder="名称，例如：产品视角拆解"
                        className="apple-input !py-1.5 !text-[12px]"
                      />
                      <input
                        value={newSkillDesc}
                        onChange={(e) => setNewSkillDesc(e.target.value)}
                        placeholder="一句话简介（可选）"
                        className="apple-input !py-1.5 !text-[12px]"
                      />
                      <textarea
                        rows={2}
                        value={newSkillPrompt}
                        onChange={(e) => setNewSkillPrompt(e.target.value)}
                        placeholder="给 AI 的指令…"
                        className="apple-input !py-1.5 !text-[12px] resize-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowNewSkillForm(false)}
                          className="px-2.5 py-1 text-[12px] text-[#6e6e73]"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newSkillName.trim() || !newSkillPrompt.trim()) return;
                            onAddCustomSkill({
                              id: `cskill-${Date.now()}`,
                              name: newSkillName.trim(),
                              shortDesc: newSkillDesc.trim() || "自定义技能",
                              prompt: newSkillPrompt.trim(),
                            });
                            setNewSkillName("");
                            setNewSkillDesc("");
                            setNewSkillPrompt("");
                            setShowNewSkillForm(false);
                            onNotify("已添加自定义技能");
                          }}
                          className="apple-btn-primary !py-1 !px-2.5 !text-[12px]"
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                BUILTIN_READING_SKILLS.filter(
                  (sk: ReadingSkill) => sk.category === activeSkillCat
                ).map((sk: ReadingSkill) => (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => handleSend(sk.prompt, sk.name)}
                    disabled={chatLoading}
                    className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-black/[0.03] transition-colors"
                  >
                    <div className="text-[12.5px] font-medium text-[#1d1d1f]">{sk.name}</div>
                    <div className="text-[11px] text-[#86868b] mt-0.5">{sk.shortDesc}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {region && <div className="mb-2 rounded-xl bg-white p-2 text-xs text-[#555]">
          <img src={region} alt="PDF 框选预览" className="w-full max-h-40 object-contain mb-2" />
          发送选区并讲解 · 需支持图片的模型
        </div>}
        {chatQuote && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-[#F5F5F7] text-[12px] text-[#3a3a3e] flex items-start justify-between gap-2">
            <span className="line-clamp-2 leading-relaxed border-l-2 border-[#1d1d1f]/30 pl-2">
              {chatQuote}
            </span>
            <button
              type="button"
              onClick={onClearQuote}
              className="text-[#86868b] hover:text-[#1d1d1f] shrink-0 p-0.5"
              aria-label="移除引用"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-black/[0.1] bg-white focus-within:border-[#0071E3]/50 focus-within:ring-4 focus-within:ring-[#0071E3]/[0.08] transition-all">
          <textarea
            ref={textareaRef}
            aria-label="输入伴读问题"
            rows={2}
            value={chatInput}
            onChange={(e) => {
              const val = e.target.value;
              setChatInput(val);
              if (val === "/") setShowSkillsMenu(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              }
              if (e.key === "Escape" && showSkillsMenu) {
                setShowSkillsMenu(false);
              }
            }}
            placeholder="提问，或输入 / 选择技能…"
            className="w-full bg-transparent resize-none px-3.5 pt-3 pb-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:outline-none"
          />

          <div className="px-2.5 pb-2.5 pt-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setShowSkillsMenu((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11.5px] font-medium transition-colors ${
                  showSkillsMenu
                    ? "bg-black/[0.08] text-[#1d1d1f]"
                    : "text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                }`}
                title="选择阅读技能"
              >
                <Wand2 className="w-3 h-3" />
                技能
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              <div className="relative min-w-0" ref={profileMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    if (profilesStore.profiles.length === 0 && !aiConfigured) {
                      onOpenSettings();
                      return;
                    }
                    setShowProfileMenu((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1 max-w-[150px] px-2 py-1 rounded-lg text-[11.5px] transition-colors ${
                    aiConfigured
                      ? "text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04]"
                      : "text-[#0071E3] hover:bg-[#0071E3]/[0.08]"
                  }`}
                  title={profilesStore.profiles.length > 0 ? "切换接口配置" : "AI 服务设置"}
                >
                  <Settings2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {profilesStore.profiles.find((p) => p.id === profilesStore.activeId)?.name ||
                      engineLabel}
                  </span>
                  {profilesStore.profiles.length > 0 && (
                    <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                  )}
                </button>

                {showProfileMenu && (
                  <div className="absolute bottom-full left-0 mb-2 w-[236px] max-w-[calc(100vw-32px)] apple-popover p-1.5 z-40">
                    {profilesStore.profiles.length > 0 && (
                      <>
                        <div className="px-2.5 pt-1.5 pb-1 text-[11px] text-[#86868b]">接口配置</div>
                        <div className="max-h-56 overflow-y-auto space-y-0.5">
                          {profilesStore.profiles.map((p: AIProviderProfile) => {
                            const selected = p.id === profilesStore.activeId;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  requestActivateAIProfile(p.id);
                                  setShowProfileMenu(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                                  selected ? "bg-black/[0.05]" : "hover:bg-black/[0.04]"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-medium text-[#1d1d1f] truncate">
                                    {p.name}
                                  </div>
                                  <div className="text-[11px] text-[#86868b] truncate">{p.model}</div>
                                </div>
                                {selected && <Check className="w-3.5 h-3.5 text-[#0071E3] shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                        <div className="my-1 h-px bg-black/[0.06]" />
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenSettings();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[12.5px] text-[#0071E3] hover:bg-[#0071E3]/[0.06] transition-colors"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      {profilesStore.profiles.length > 0 ? "管理接口配置…" : "添加 / 配置接口…"}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {chatLoading ? (
              <button
                type="button"
                onClick={stopGeneration}
                className="w-7 h-7 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center shrink-0"
                title="停止生成"
                aria-label="停止生成"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!chatInput.trim() && !region}
                className="w-7 h-7 rounded-full bg-[#1d1d1f] text-white hover:bg-[#3a3a3e] disabled:opacity-25 flex items-center justify-center shrink-0 transition-all"
                title="发送 (Enter)"
                aria-label="发送问题"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
      {confirmDialog}
    </aside>
  );
}
