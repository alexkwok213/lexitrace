"use client";

import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Sparkles,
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
  Terminal,
  Globe,
  ChevronDown,
  Loader2,
} from "lucide-react";
import {
  BUILTIN_READING_SKILLS,
  SKILL_CATEGORIES,
  type ReadingSkill,
  type SkillCategory,
} from "@/lib/reading-skills";
import type {
  AISettings,
  ChatMessage,
  CustomReadingSkill,
  DocumentItem,
} from "@/lib/types";

interface AICompanionSidebarProps {
  activeDoc: DocumentItem;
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
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

function formatWorkedDuration(ms?: number): string | null {
  if (!ms || ms < 200) return null;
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
  "skill-socratic",
];

export function AICompanionSidebar({
  activeDoc,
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
}: AICompanionSidebarProps) {
  // Resizable width (380px default, persisted in localStorage, expandable up to 640px)
  const [width, setWidth] = useState(400);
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
    } catch {}
  }, []);

  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingEngine, setStreamingEngine] = useState<string | undefined>(undefined);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [summarizing, setSummarizing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);

  // Popover Skill Picker (triggered by button OR typing "/" in composer)
  const [showSkillsMenu, setShowSkillsMenu] = useState(false);
  const [activeSkillCat, setActiveSkillCat] = useState<SkillCategory>("overview");
  const [showNewSkillForm, setShowNewSkillForm] = useState(false);
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillDesc, setNewSkillDesc] = useState("");
  const [newSkillPrompt, setNewSkillPrompt] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages.length, chatLoading, streamingContent.length]);

  // Live timer while waiting for LLM / local CLI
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

  // Drag resize handlers with full-screen overlay guard (zero accidental text selection)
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
      } catch {}
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [width]);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setChatLoading(false);
  };

  const runChatRequest = async (historyToSend: ChatMessage[], quote?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setChatLoading(true);
    setStreamingContent("");
    setStreamingThinking("");
    setStreamingEngine(undefined);
    const started = Date.now();

    let accText = "";
    let accThinking = "";
    let engineUsed: string | undefined;

    try {
      const res = await fetch("/api/ai/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          docTitle: activeDoc.title,
          docContent: activeDoc.paragraphs.join("\n\n"),
          messages: historyToSend,
          quote,
          settings,
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "");
        throw new Error(errText || `请求失败 (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payloadStr = trimmed.slice(5).trim();
          if (!payloadStr) continue;
          try {
            const evt = JSON.parse(payloadStr) as {
              type: string;
              text?: string;
              engineUsed?: string;
              message?: string;
            };
            if (evt.type === "meta" && evt.engineUsed) {
              engineUsed = evt.engineUsed;
              setStreamingEngine(evt.engineUsed);
            } else if (evt.type === "thinking" && evt.text) {
              accThinking += evt.text;
              setStreamingThinking(accThinking);
            } else if (evt.type === "delta" && evt.text) {
              accText += evt.text;
              setStreamingContent(accText);
            } else if (evt.type === "error") {
              throw new Error(evt.message || "流式响应错误");
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && parseErr.message !== "Unexpected end of JSON input") {
              throw parseErr;
            }
          }
        }
      }

      const finalText = accText.trim() || "（未返回有效内容，请重试）";
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        role: "assistant",
        content: finalText,
        elapsedMs: Date.now() - started,
        engineUsed,
        createdAt: new Date().toISOString(),
      };
      onReplaceChat(activeDoc.id, [...historyToSend, assistantMsg]);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        // Keep whatever partial tokens already streamed!
        if (accText.trim()) {
          onReplaceChat(activeDoc.id, [
            ...historyToSend,
            {
              id: `msg-${Date.now() + 1}`,
              role: "assistant",
              content: `${accText.trim()}\n\n*（已手动停止生成）*`,
              elapsedMs: Date.now() - started,
              engineUsed,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        onNotify("已停止生成");
        return;
      }
      onReplaceChat(activeDoc.id, [
        ...historyToSend,
        {
          id: `msg-${Date.now() + 1}`,
          role: "assistant",
          content: accText.trim()
            ? `${accText.trim()}\n\n**中断提示**：${err instanceof Error ? err.message : "连接中断"}`
            : `**请求失败**：${err instanceof Error ? err.message : "请检查 AI 引擎配置"}`,
          elapsedMs: Date.now() - started,
          engineUsed,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      abortRef.current = null;
      setChatLoading(false);
      setStreamingContent("");
      setStreamingThinking("");
      setStreamingEngine(undefined);
    }
  };

  const handleSend = async (customPrompt?: string, skillName?: string) => {
    const text = (customPrompt ?? chatInput).trim();
    if (!text || chatLoading) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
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

    await runChatRequest(nextMessages, userMsg.quote);
  };

  const handleRegenerate = async (assistantIndex: number) => {
    if (chatLoading) return;
    const trimmed = chatMessages.slice(0, assistantIndex);
    if (trimmed.length === 0) return;
    const lastUser = trimmed[trimmed.length - 1];
    onReplaceChat(activeDoc.id, trimmed);
    await runChatRequest(trimmed, lastUser?.quote);
  };

  const handleSummarizeToKnowledge = async () => {
    if (summarizing) return;
    setSummarizing(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "summarize",
          docTitle: activeDoc.title,
          docContent: activeDoc.paragraphs.join("\n\n"),
          messages: chatMessages,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "总结生成失败");
      onApplyAISummary(activeDoc.id, {
        summary: data.summary || "",
        noteTitle: data.noteTitle || `AI 总结：${activeDoc.title}`,
        noteParagraphs: Array.isArray(data.noteParagraphs) ? data.noteParagraphs : [data.summary],
        cues: Array.isArray(data.cues) ? data.cues : [],
        concept: data.concept,
      });
      onNotify("已提炼总结：同步存入「文章与笔记库」「康奈尔笔记」与「AI 概念库」！");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "总结失败");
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
      ? `CLI · ${settings.cliTool || "agy"}`
      : settings.apiKey?.trim()
      ? settings.model || "HTTP API"
      : "演示模式";

  const featuredSkills = BUILTIN_READING_SKILLS.filter((s) => FEATURED_SKILL_IDS.includes(s.id));

  return (
    <aside
      style={{ width }}
      className={`shrink-0 bg-white border-l border-stone-200/80 flex flex-col h-screen relative ${
        isDragging ? "select-none" : "select-text"
      }`}
    >
      {/* Full-screen transparent drag guard prevents text selection & hover flicker anywhere while resizing */}
      {isDragging && <div className="fixed inset-0 z-50 cursor-col-resize select-none" />}

      {/* Wide, forgiving Drag Resize Handle straddling the left border */}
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
          setWidth(400);
          setIsWide(false);
          try {
            window.localStorage.setItem("lexitrace.aiWidth", "400");
          } catch {}
        }}
        title="拖动调整伴读栏宽度（双击恢复默认）"
        className="w-3 -left-1.5 cursor-col-resize absolute top-0 bottom-0 z-30 group flex items-center justify-center select-none"
      >
        <div
          className={`w-[2px] h-full transition-colors ${
            isDragging ? "bg-amber-500" : "bg-transparent group-hover:bg-amber-400/80"
          }`}
        />
      </div>

      {/* Minimal Modern Header */}
      <div className="h-14 shrink-0 px-4 border-b border-stone-100 flex items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="text-sm font-semibold text-stone-900 truncate">AI 伴读助手</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              if (chatMessages.length === 0) return;
              if (confirm("开启新对话并清空当前文章的聊天记录吗？")) {
                stopGeneration();
                onReplaceChat(activeDoc.id, []);
              }
            }}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 hover:bg-stone-100 transition-colors"
            title="新建对话（清空当前聊天）"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              const nextWide = !isWide;
              setIsWide(nextWide);
              setWidth(nextWide ? 540 : 400);
            }}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 hover:bg-stone-100 transition-colors"
            title={isWide ? "恢复标准宽度" : "加宽伴读视野"}
          >
            {isWide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            onClick={handleSummarizeToKnowledge}
            disabled={summarizing}
            className="ml-1 px-2.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 disabled:opacity-50 inline-flex items-center gap-1"
            title="将本文与本次对话一键提炼到知识库、康奈尔笔记与概念库"
          >
            {summarizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            )}
            提炼总结
          </button>
        </div>
      </div>

      {/* Chat Stream (Full-Width Clean Editorial Layout, Antigravity Style) */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        {chatMessages.length === 0 ? (
          <div className="pt-6 space-y-6">
            <div className="text-center space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-stone-950 text-amber-300 mx-auto flex items-center justify-center shadow-sm">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-semibold text-stone-900">已挂载全文，随时开始精读对话</h3>
              <p className="text-xs text-stone-400 leading-relaxed max-w-[280px] mx-auto">
                挑一个阅读技能一键开聊，或在下方输入 <code className="px-1 py-0.5 rounded bg-stone-100 text-stone-600">/</code> 呼出全部 12 种精读方式。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {featuredSkills.map((sk) => (
                <button
                  key={sk.id}
                  onClick={() => handleSend(sk.prompt, sk.name)}
                  disabled={chatLoading}
                  className="text-left p-3 rounded-xl border border-stone-200/80 hover:border-amber-400 hover:bg-amber-50/30 transition-all group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-stone-900 flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-amber-500" />
                      {sk.name}
                    </span>
                    <span className="text-[11px] text-stone-300 group-hover:text-amber-600">→</span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">{sk.shortDesc}</p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          chatMessages.map((msg, idx) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-2xl rounded-tr-md bg-stone-100/95 border border-stone-200/70 px-3.5 py-2.5 text-[13px] text-stone-900 leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                    {msg.skillName && (
                      <div className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                        <Wand2 className="w-2.5 h-2.5" /> {msg.skillName}
                      </div>
                    )}
                    {msg.quote && (
                      <div className="mb-1.5 pl-2.5 border-l-2 border-amber-400 text-xs text-stone-500 italic">
                        “{msg.quote}”
                      </div>
                    )}
                    <div className="whitespace-pre-wrap">
                      {msg.skillName ? `请用「${msg.skillName}」方式带我精读本文` : msg.content}
                    </div>
                  </div>
                </div>
              );
            }

            // Assistant message: Full-width clean unboxed Markdown (Antigravity / Claude aesthetic)
            const worked = formatWorkedDuration(msg.elapsedMs);
            return (
              <div key={msg.id} className="space-y-2">
                {(worked || msg.engineUsed) && (
                  <div className="text-[11px] text-stone-400 flex items-center gap-1.5">
                    <span>{worked ? `Thought for ${worked}` : "AI 回复"}</span>
                    {msg.engineUsed && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[10px]">
                          {msg.engineUsed.replace("local-cli:", "")}
                        </span>
                      </>
                    )}
                  </div>
                )}

                <div className="ai-markdown">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                </div>

                {/* Message Action Toolbar (Antigravity style) */}
                <div className="pt-1 flex items-center gap-1 text-stone-400">
                  <button
                    onClick={() => handleCopy(msg)}
                    className="p-1.5 rounded-lg hover:bg-stone-100 hover:text-stone-700 transition-colors"
                    title="复制回答"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    onClick={() => handleRegenerate(idx)}
                    disabled={chatLoading}
                    className="p-1.5 rounded-lg hover:bg-stone-100 hover:text-stone-700 transition-colors disabled:opacity-40"
                    title="重新生成"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      onSaveSingleMessageAsNote(activeDoc.title, msg);
                      setSavedMsgId(msg.id);
                      setTimeout(() => setSavedMsgId(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-amber-50 hover:text-amber-800 text-[11px] transition-colors"
                    title="将这条精彩回答单独保存进「文章与笔记库」"
                  >
                    {savedMsgId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">已存笔记</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span>存笔记</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => speakText(msg.content)}
                    className="p-1.5 rounded-lg hover:bg-stone-100 hover:text-stone-700 transition-colors"
                    title="朗读回复"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="ml-auto text-[11px] text-stone-400">
                    {formatRelativeTime(msg.createdAt)}
                  </span>
                </div>
              </div>
            );
          })
        )}

        {/* Interrupted / Unanswered last user message recovery bar */}
        {!chatLoading &&
          chatMessages.length > 0 &&
          chatMessages[chatMessages.length - 1].role === "user" && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900">
              <span>上一条提问尚未收到回复</span>
              <button
                onClick={() =>
                  runChatRequest(chatMessages, chatMessages[chatMessages.length - 1].quote)
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900 text-white text-[11px] font-medium hover:bg-stone-800"
              >
                <RotateCw className="w-3 h-3" /> 重新发送
              </button>
            </div>
          )}

        {/* Live Streaming Assistant Reply + Working Timer */}
        {chatLoading && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                </span>
                <span>
                  {streamingContent ? "Streaming" : streamingThinking ? "Thinking" : "Working"} ·{" "}
                  {elapsedSec}s
                  <span className="ml-1.5 font-mono text-[10px]">
                    {(streamingEngine || engineLabel).replace("local-cli:", "")}
                  </span>
                </span>
              </div>
              <button
                onClick={stopGeneration}
                className="text-[11px] text-stone-400 hover:text-stone-800 px-2 py-0.5 rounded hover:bg-stone-100"
              >
                停止
              </button>
            </div>

            {streamingThinking && !streamingContent && (
              <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/70 text-[11px] text-stone-500 leading-relaxed max-h-32 overflow-y-auto whitespace-pre-wrap">
                {streamingThinking}
              </div>
            )}

            {streamingContent && (
              <div className="ai-markdown">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingContent}</ReactMarkdown>
                <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse ml-1 align-middle" />
              </div>
            )}
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Unified Modern Composer Area + Popover Skills Drawer */}
      <div className="p-3.5 pt-2 bg-white border-t border-stone-100 relative">
        {/* Popover Reading Skills Menu (Opens cleanly upward above composer!) */}
        {showSkillsMenu && (
          <div className="absolute bottom-full left-3.5 right-3.5 mb-2 bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden z-40">
            <div className="px-3 pt-2.5 pb-2 border-b border-stone-100 flex items-center justify-between gap-2 bg-stone-50/70">
              <div className="flex items-center gap-1">
                {SKILL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveSkillCat(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      activeSkillCat === cat.id
                        ? "bg-stone-900 text-white"
                        : "text-stone-600 hover:bg-stone-200/70"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setShowSkillsMenu(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/60"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-2.5 max-h-64 overflow-y-auto space-y-1.5">
              {activeSkillCat === "custom" ? (
                <div className="space-y-1.5">
                  {customSkills.map((sk) => (
                    <div
                      key={sk.id}
                      className="flex items-center gap-1 rounded-xl border border-stone-200 hover:border-amber-400 pr-1.5"
                    >
                      <button
                        onClick={() => handleSend(sk.prompt, sk.name)}
                        className="flex-1 text-left px-3 py-2 min-w-0"
                      >
                        <div className="text-xs font-semibold text-stone-900 truncate flex items-center gap-1.5">
                          <Wand2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          {sk.name}
                        </div>
                        <div className="text-[11px] text-stone-400 truncate mt-0.5">
                          {sk.shortDesc}
                        </div>
                      </button>
                      <button
                        onClick={() => onDeleteCustomSkill(sk.id)}
                        className="p-1.5 text-stone-300 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  {!showNewSkillForm ? (
                    <button
                      onClick={() => setShowNewSkillForm(true)}
                      className="w-full py-2 rounded-xl border border-dashed border-stone-300 text-xs text-stone-500 hover:border-stone-500 hover:text-stone-800 flex items-center justify-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> 新建自定义阅读技能
                    </button>
                  ) : (
                    <div className="p-2.5 rounded-xl border border-stone-200 bg-stone-50 space-y-2 text-xs">
                      <input
                        value={newSkillName}
                        onChange={(e) => setNewSkillName(e.target.value)}
                        placeholder="技能名称（如：产品经理视角拆解）"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={newSkillDesc}
                        onChange={(e) => setNewSkillDesc(e.target.value)}
                        placeholder="一句话简介（可选）"
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <textarea
                        rows={2}
                        value={newSkillPrompt}
                        onChange={(e) => setNewSkillPrompt(e.target.value)}
                        placeholder="输入给 AI 的提示词指令..."
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs resize-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => setShowNewSkillForm(false)}
                          className="px-2.5 py-1 rounded-lg text-stone-500 hover:bg-stone-200"
                        >
                          取消
                        </button>
                        <button
                          onClick={() => {
                            if (!newSkillName.trim() || !newSkillPrompt.trim()) return;
                            onAddCustomSkill({
                              id: `cskill-${Date.now()}`,
                              name: newSkillName.trim(),
                              shortDesc: newSkillDesc.trim() || "自定义阅读法",
                              prompt: newSkillPrompt.trim(),
                            });
                            setNewSkillName("");
                            setNewSkillDesc("");
                            setNewSkillPrompt("");
                            setShowNewSkillForm(false);
                            onNotify("已保存自定义阅读技能");
                          }}
                          className="px-3 py-1 rounded-lg bg-stone-900 text-white font-medium"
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
                    onClick={() => handleSend(sk.prompt, sk.name)}
                    disabled={chatLoading}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-amber-50/60 border border-transparent hover:border-amber-200 transition-all"
                  >
                    <div className="text-xs font-semibold text-stone-900 flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      {sk.name}
                    </div>
                    <div className="text-[11px] text-stone-500 mt-0.5 pl-5">{sk.shortDesc}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Quoted snippet preview */}
        {chatQuote && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-950 flex items-start justify-between gap-2">
            <span className="line-clamp-2 italic">引用：“{chatQuote}”</span>
            <button onClick={onClearQuote} className="text-amber-700 hover:text-amber-950 shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Unified Rounded Composer Card */}
        <div className="rounded-2xl border border-stone-200 bg-stone-50/70 focus-within:bg-white focus-within:border-stone-400 focus-within:shadow-sm transition-all">
          <textarea
            ref={textareaRef}
            rows={2}
            value={chatInput}
            onChange={(e) => {
              const val = e.target.value;
              setChatInput(val);
              if (val === "/") {
                setShowSkillsMenu(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
              if (e.key === "Escape" && showSkillsMenu) {
                setShowSkillsMenu(false);
              }
            }}
            placeholder="针对本文提问，或输入 / 呼出 12 种阅读技能..."
            className="w-full bg-transparent resize-none px-3.5 pt-3 pb-1.5 text-[13px] text-stone-900 placeholder:text-stone-400 focus:outline-none"
          />

          {/* Composer Bottom Utility Bar */}
          <div className="px-2.5 pb-2.5 pt-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                onClick={() => setShowSkillsMenu((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  showSkillsMenu
                    ? "bg-stone-900 text-white"
                    : "bg-white border border-stone-200/90 text-stone-700 hover:border-amber-400 hover:text-stone-950"
                }`}
                title="选择 12 种内置阅读方式或自定义技能"
              >
                <Wand2 className="w-3 h-3 text-amber-500" />
                阅读技能
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              <button
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-stone-500 hover:bg-stone-200/60 hover:text-stone-800 truncate transition-colors"
                title="切换本地 CLI / HTTP API 引擎"
              >
                {settings.chatEngine === "local-cli" ? (
                  <Terminal className="w-3 h-3 text-emerald-600 shrink-0" />
                ) : (
                  <Globe className="w-3 h-3 text-sky-600 shrink-0" />
                )}
                <span className="truncate">{engineLabel}</span>
              </button>
            </div>

            {chatLoading ? (
              <button
                onClick={stopGeneration}
                className="w-8 h-8 rounded-xl bg-stone-900 text-white hover:bg-stone-700 flex items-center justify-center shrink-0"
                title="停止生成"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                onClick={() => handleSend()}
                disabled={!chatInput.trim()}
                className="w-8 h-8 rounded-xl bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-30 flex items-center justify-center shrink-0 transition-opacity"
                title="发送 (Enter)"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
