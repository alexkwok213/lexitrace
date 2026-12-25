"use client";

import React from "react";
import {
  BookOpen,
  Library,
  BookA,
  Quote,
  Lightbulb,
  NotebookPen,
  RotateCcw,
  Settings,
  Sparkles,
  CheckCircle2,
  Loader2,
  History,
  PanelLeftClose,
  Cloud,
  CloudOff,
} from "lucide-react";

export type NavTab =
  | "read"
  | "library"
  | "words"
  | "sentences"
  | "history"
  | "concepts"
  | "notes"
  | "review";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  counts: {
    docs: number;
    words: number;
    sentences: number;
    lookups: number;
    concepts: number;
    dueReview: number;
  };
  hasApiKey: boolean;
  engineBadge?: string;
  syncStatus: "saved" | "saving" | "error";
  storageMode: "supabase" | "local";
  supabaseConfigured: boolean;
  userEmail: string | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onOpenSettings: () => void;
  onOpenCloudSync: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  counts,
  hasApiKey,
  engineBadge,
  syncStatus,
  storageMode,
  supabaseConfigured,
  userEmail,
  collapsed,
  onToggleCollapse,
  onOpenSettings,
  onOpenCloudSync,
}: SidebarProps) {
  if (collapsed) return null;
  const learningItems: { id: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: "read", label: "沉浸精读", icon: <BookOpen className="w-4 h-4" /> },
    { id: "library", label: "文章与笔记库", icon: <Library className="w-4 h-4" />, badge: counts.docs },
    { id: "words", label: "单词本", icon: <BookA className="w-4 h-4" />, badge: counts.words },
    { id: "sentences", label: "句子库", icon: <Quote className="w-4 h-4" />, badge: counts.sentences },
  ];

  const knowledgeItems: { id: NavTab; label: string; icon: React.ReactNode; badge?: number; alert?: boolean }[] = [
    { id: "history", label: "查词与阅读记录", icon: <History className="w-4 h-4" />, badge: counts.lookups },
    { id: "concepts", label: "AI 概念库", icon: <Lightbulb className="w-4 h-4" />, badge: counts.concepts },
    { id: "notes", label: "康奈尔笔记", icon: <NotebookPen className="w-4 h-4" /> },
    {
      id: "review",
      label: "复习中心",
      icon: <RotateCcw className="w-4 h-4" />,
      badge: counts.dueReview,
      alert: counts.dueReview > 0,
    },
  ];

  return (
    <aside className="w-60 shrink-0 bg-white border-r border-stone-200 flex flex-col h-screen sticky top-0 select-none">
      {/* Brand */}
      <div className="px-4 py-4 border-b border-stone-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-stone-950 text-amber-300 flex items-center justify-center font-bold text-xs tracking-tight shadow-xs shrink-0">
            LT
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-stone-950 truncate flex items-center gap-1.5">
              LexiTrace
              <span className="text-[11px] font-medium text-stone-400">词迹</span>
            </div>
            <div className="text-[11px] text-stone-500 truncate">AI 精读 · 语境溯源知识库</div>
          </div>
        </div>
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 hover:bg-stone-100 shrink-0"
            title="收起左侧导航栏 (⌘\)"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Nav Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div>
          <div className="px-2.5 mb-2 text-[11px] font-medium uppercase tracking-wider text-stone-400">
            学习空间
          </div>
          <div className="space-y-0.5">
            {learningItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-stone-900 text-white font-medium"
                      : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded-full ${
                        active ? "bg-white/20 text-white" : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="px-2.5 mb-2 text-[11px] font-medium uppercase tracking-wider text-stone-400">
            知识管理
          </div>
          <div className="space-y-0.5">
            {knowledgeItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-stone-900 text-white font-medium"
                      : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded-full ${
                        active
                          ? "bg-white/20 text-white"
                          : item.alert
                          ? "bg-amber-100 text-amber-800 font-medium"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Bottom Status & AI Settings */}
      <div className="p-3 border-t border-stone-100 space-y-2">
        {supabaseConfigured && (
          <button
            onClick={onOpenCloudSync}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-colors ${
              storageMode === "supabase"
                ? "border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 text-emerald-900"
                : "border-stone-200 hover:bg-stone-50 text-stone-700"
            }`}
          >
            <span className="flex items-center gap-2 font-medium min-w-0">
              {storageMode === "supabase" ? (
                <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              )}
              <span className="truncate">
                {storageMode === "supabase" ? userEmail || "Supabase 云端" : "登录云同步"}
              </span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                storageMode === "supabase"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-stone-100 text-stone-600"
              }`}
            >
              {storageMode === "supabase" ? "云端" : "未登录"}
            </span>
          </button>
        )}

        <button
          onClick={onOpenSettings}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-stone-200 hover:bg-stone-50 text-xs transition-colors"
        >
          <span className="flex items-center gap-2 text-stone-700 font-medium">
            <Settings className="w-3.5 h-3.5 text-stone-500" />
            AI 设置与导出
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
              hasApiKey
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            <Sparkles className="w-2.5 h-2.5" />
            {engineBadge || (hasApiKey ? "已连接" : "演示模式")}
          </span>
        </button>

        <div className="flex items-center justify-between px-2 py-1 text-[11px] text-stone-500">
          <span>{storageMode === "supabase" ? "Supabase · RLS" : "Local-First · 本地"}</span>
          <span className="inline-flex items-center gap-1">
            {syncStatus === "saving" ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" /> 同步中
              </>
            ) : syncStatus === "error" ? (
              <span className="text-red-500">保存异常</span>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />{" "}
                {storageMode === "supabase" ? "云端+本地已同步" : "本地已持久化"}
              </>
            )}
          </span>
        </div>
      </div>
    </aside>
  );
}
