"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Library,
  BookA,
  Quote,
  Lightbulb,
  NotebookPen,
  RotateCcw,
  Settings,
  History,
  Home,
  PanelLeftClose,
  Cloud,
  X,
  Loader2,
  ChevronRight,
  Search,
} from "lucide-react";
import { APP_VERSION } from "@/lib/changelog";

export type NavTab =
  | "home"
  | "read"
  | "library"
  | "words"
  | "sentences"
  | "history"
  | "concepts"
  | "notes"
  | "review"
  | "account";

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
  hasApiKey?: boolean;
  engineBadge?: string;
  syncStatus: "saved" | "saving" | "error";
  storageMode: "supabase" | "local" | "browser";
  supabaseConfigured?: boolean;
  userEmail: string | null;
  userUsername?: string | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onOpenSettings: () => void;
  onOpenCloudSync: () => void;
  onOpenGlobalSearch?: () => void;
  hasUnreadChangelog?: boolean;
  onMarkChangelogRead?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  /** Optional segmented tabs shown in the 52px header (used in Reader to unify [导航 | 目录 | 标注]). */
  headerTabs?: React.ReactNode;
  /** Optional alternative body replacing nav + footer when another tab (目录/标注) is active. */
  altContent?: React.ReactNode;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  counts,
  syncStatus,
  storageMode,
  userEmail,
  userUsername,
  collapsed,
  onToggleCollapse,
  onOpenSettings,
  onOpenCloudSync,
  onOpenGlobalSearch,
  hasUnreadChangelog,
  onMarkChangelogRead,
  mobileOpen,
  onCloseMobile,
  headerTabs,
  altContent,
}: SidebarProps) {
  const items: {
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
    showPill?: boolean;
  }[] = [
    { id: "home", label: "主页", icon: <Home className="w-[17px] h-[17px]" /> },
    {
      id: "library",
      label: "文库",
      icon: <Library className="w-[17px] h-[17px]" />,
      count: counts.docs,
    },
    { id: "read", label: "阅读", icon: <BookOpen className="w-[17px] h-[17px]" /> },
    { id: "words", label: "单词", icon: <BookA className="w-[17px] h-[17px]" />, count: counts.words },
    {
      id: "sentences",
      label: "句子",
      icon: <Quote className="w-[17px] h-[17px]" />,
      count: counts.sentences,
    },
    { id: "review", label: "复习", icon: <RotateCcw className="w-[17px] h-[17px]" />, count: counts.dueReview, showPill: counts.dueReview > 0 },
    { id: "history", label: "记录", icon: <History className="w-[17px] h-[17px]" /> },
    { id: "concepts", label: "概念", icon: <Lightbulb className="w-[17px] h-[17px]" />, count: counts.concepts },
    { id: "notes", label: "笔记", icon: <NotebookPen className="w-[17px] h-[17px]" /> },
  ];

  const handleNav = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile?.();
  };

  const shortEmail = userEmail ? userEmail.split("@")[0] : null;
  const isCloudUser = storageMode === "supabase" && Boolean(userEmail || userUsername);
  const displayUsername = userUsername || shortEmail || "已登录";
  const avatarChar = (Array.from(displayUsername)[0] || "U").toUpperCase();

  const defaultDesktopWidth = headerTabs ? 244 : 216;
  const [customWidth, setCustomWidth] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const draggingRef = useRef(false);
  const widthRef = useRef<number>(defaultDesktopWidth);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("lexitrace.leftSidebarWidth"));
      if (Number.isFinite(saved) && saved >= 208 && saved <= 400) {
        setCustomWidth(saved);
        widthRef.current = saved;
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const next = Math.min(400, Math.max(208, Math.round(e.clientX)));
      widthRef.current = next;
      setCustomWidth(next);
    };
    const onMouseUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      setIsDragging(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try {
        window.localStorage.setItem("lexitrace.leftSidebarWidth", String(widthRef.current));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const panel = (
    <aside
      style={!mobileOpen && customWidth ? { width: `${customWidth}px` } : undefined}
      className={`relative flex flex-col h-full ${
        mobileOpen
          ? "w-[248px]"
          : customWidth
          ? ""
          : headerTabs
          ? "w-[236px] xl:w-[252px]"
          : "w-[208px] xl:w-[224px]"
      } bg-[#F5F5F7] border-r border-black/[0.06] select-none ${
        mobileOpen ? "shadow-2xl" : "sticky top-0 h-screen shrink-0"
      }`}
    >
      {/* Right-edge drag-to-resize handle on desktop (matches right AICompanionSidebar) */}
      {!mobileOpen && (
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
            setCustomWidth(null);
            widthRef.current = defaultDesktopWidth;
            try {
              window.localStorage.removeItem("lexitrace.leftSidebarWidth");
            } catch {
              // ignore
            }
          }}
          title="拖动调整宽度（双击恢复默认）"
          className="hidden lg:flex w-2.5 -right-1.5 cursor-col-resize absolute top-0 bottom-0 z-30 group items-center justify-center select-none"
        >
          <div
            className={`w-[2px] h-full transition-colors ${
              isDragging ? "bg-[#0071E3]" : "bg-transparent group-hover:bg-[#0071E3]/40"
            }`}
          />
        </div>
      )}
      {/* Brand / Unified Reader Header */}
      <div
        className={`h-[52px] shrink-0 flex items-center justify-between ${
          headerTabs
            ? "px-2.5 gap-1.5 border-b border-black/[0.06]"
            : "pl-[18px] pr-3"
        }`}
      >
        {headerTabs ? (
          <div className="flex-1 min-w-0">{headerTabs}</div>
        ) : (
          <button
            type="button"
            onClick={() => handleNav("home")}
            title="返回工作台主页"
            className="flex items-center gap-1.5 min-w-0 rounded-[8px] hover:opacity-80 transition-opacity"
          >
            <div className="w-6 h-6 rounded-[7px] bg-[#0071E3] text-white flex items-center justify-center shadow-[0_1px_4px_rgba(0,113,227,0.25)] shrink-0">
              <BookOpen className="w-3.5 h-3.5" strokeWidth={2.3} />
            </div>
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
              LexiTrace
            </span>
          </button>
        )}
        {mobileOpen ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="apple-icon-btn !w-7 !h-7 lg:hidden shrink-0"
            aria-label="关闭导航"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="apple-icon-btn !w-7 !h-7 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
              title="收起侧栏 (⌘\ / ⌘/)"
              aria-label="收起侧栏"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {altContent !== undefined ? (
        <div className="flex-1 flex flex-col min-h-0 bg-white">{altContent}</div>
      ) : (
        <>
          {onOpenGlobalSearch && (
            <div className="px-2.5 pt-1 pb-1.5">
              <button
                type="button"
                onClick={() => {
                  onOpenGlobalSearch();
                  onCloseMobile?.();
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-[9px] bg-black/[0.035] hover:bg-black/[0.06] active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 text-[13px] text-[#6e6e73] transition-all"
                title="搜索全库 (⌘K)"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Search className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  <span className="truncate">搜索知识库…</span>
                </span>
                <kbd className="apple-kbd !bg-white/80">
                  ⌘K
                </kbd>
              </button>
            </div>
          )}
          {/* Navigation */}
          <nav aria-label="主导航" className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
        {items.map((item) => {
          const active = activeTab === item.id;
          return (
              <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-[9px] text-[14.5px] active:scale-[0.985] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                active
                  ? "bg-black/[0.06] text-[#1d1d1f] font-medium"
                  : "text-[#3a3a3e] hover:bg-black/[0.035]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span className={active ? "text-[#1d1d1f]" : "text-[#86868b]"}>
                  {item.icon}
                </span>
                {item.label}
              </span>
              {item.count !== undefined && item.count > 0 && (
                item.showPill ? (
                  <span className="min-w-[20px] px-1.5 py-0.5 rounded-full bg-[#0071E3] text-white text-[11px] font-semibold text-center leading-none tabular-nums">
                    {item.count > 99 ? "99+" : item.count}
                  </span>
                ) : (
                  <span className="text-[12.5px] text-[#98989f] tabular-nums font-normal">
                    {item.count}
                  </span>
                )
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-2.5 pb-3 pt-2 border-t border-black/[0.05] space-y-0.5">
        {isCloudUser ? (
          <button
            type="button"
            aria-current={activeTab === "account" ? "page" : undefined}
            onClick={() => handleNav("account")}
            title="账号信息"
            aria-label="账号信息"
            data-testid="sidebar-account-btn"
            className={`w-full flex items-center gap-1.5 px-3 py-2 rounded-[9px] transition-colors ${
              activeTab === "account"
                ? "bg-black/[0.06]"
                : "hover:bg-black/[0.035]"
            }`}
          >
            <span className="-ml-1 w-6 h-6 rounded-full bg-[#1d1d1f] text-white text-[11px] font-semibold flex items-center justify-center shrink-0 select-none">
              {avatarChar}
            </span>
            <span className="flex-1 min-w-0 text-left">
              <span className="block text-[14px] font-medium text-[#1d1d1f] truncate leading-[1.3]">
                {displayUsername}
              </span>
              <span className="block text-[12px] text-[#86868b] truncate leading-[1.3] mt-0.5">
                账号与同步
              </span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#98989f] shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenCloudSync();
              onCloseMobile?.();
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-[9px] text-[14px] text-[#3a3a3e] hover:bg-black/[0.04] transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Cloud className="w-[17px] h-[17px] shrink-0 text-[#6e6e73]" />
              <span className="truncate">登录 / 注册</span>
            </span>
            <span className="text-[12px] text-[#98989f] shrink-0 ml-2 tabular-nums">
              {syncStatus === "saving"
                ? "保存中…"
                : syncStatus === "error"
                ? "保存失败"
                : "存本机"}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile?.();
          }}
          className="w-full flex items-center justify-between px-3 py-2 rounded-[9px] text-[14px] text-[#3a3a3e] hover:bg-black/[0.04] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Settings className="w-[17px] h-[17px] text-[#6e6e73]" />
            设置
          </span>
          {syncStatus === "saving" && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#86868b]" />
          )}
        </button>

        <div className="pl-[39px] pr-3 pt-1.5 pb-0.5 text-[12px] text-[#98989f] flex items-center justify-between">
          <Link
            href="/whats-new"
            onClick={onMarkChangelogRead}
            className="inline-flex items-center gap-1.5 tabular-nums hover:text-[#0071E3] transition-colors"
          >
            <span>版本 {APP_VERSION}</span>
            {hasUnreadChangelog && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#0071E3]" aria-label="有新版本说明" />
            )}
          </Link>
          <Link
            href="/"
            onClick={onCloseMobile}
            className="hover:text-[#0071E3] transition-colors"
          >
            官网
          </Link>
        </div>
      </div>
        </>
      )}
    </aside>
  );

  if (mobileOpen) {
    return (
      <div className="fixed inset-0 z-40 lg:hidden">
        <div
          className="absolute inset-0 bg-black/20"
          onClick={onCloseMobile}
        />
        <div className="relative h-full w-fit">{panel}</div>
      </div>
    );
  }

  if (collapsed) return null;
  return <div className="hidden lg:block shrink-0 sticky top-0 h-screen">{panel}</div>;
}
