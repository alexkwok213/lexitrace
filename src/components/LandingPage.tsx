"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookA,
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  Library,
  MousePointerClick,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { APP_VERSION } from "@/lib/changelog";

interface DemoWord {
  key: string;
  phonetic: string;
  pos: string;
  meaning: string;
}

const DEMO_WORDS: Record<string, DemoWord> = {
  serendipity: {
    key: "serendipity",
    phonetic: "/ˌserənˈdɪpəti/",
    pos: "n.",
    meaning: "机缘巧合；意外之喜",
  },
  deliberate: {
    key: "deliberate",
    phonetic: "/dɪˈlɪbərət/",
    pos: "adj.",
    meaning: "刻意的；从容审慎的",
  },
  nuance: {
    key: "nuance",
    phonetic: "/ˈnjuːɑːns/",
    pos: "n.",
    meaning: "细微差别；微妙之处",
  },
  curiosity: {
    key: "curiosity",
    phonetic: "/ˌkjʊriˈɑːsəti/",
    pos: "n.",
    meaning: "好奇心；求知欲",
  },
};

const PARAGRAPH_TOKENS: Array<{ text: string; wordKey?: string }> = [
  { text: "Much of what we learn does not arrive through " },
  { text: "serendipity", wordKey: "serendipity" },
  { text: " alone. It grows out of " },
  { text: "deliberate", wordKey: "deliberate" },
  { text: " attention — the willingness to pause over a good sentence, notice its " },
  { text: "nuance", wordKey: "nuance" },
  { text: ", and follow a small thread of " },
  { text: "curiosity", wordKey: "curiosity" },
  { text: " until it leads somewhere unexpected." },
];

interface SessionUser {
  email?: string | null;
  username?: string | null;
}

export function LandingPage() {
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [selectedWordKey, setSelectedWordKey] = useState<string>("serendipity");
  const [savedWords, setSavedWords] = useState<string[]>([]);
  const [showGloss, setShowGloss] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { user?: SessionUser | null } | null) => {
        if (!cancelled) setSessionUser(data?.user || null);
      })
      .catch(() => {
        if (!cancelled) setSessionUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentWord = DEMO_WORDS[selectedWordKey] || DEMO_WORDS.serendipity;
  const isCurrentSaved = savedWords.includes(currentWord.key);
  const loggedInLabel =
    sessionUser?.username ||
    (sessionUser?.email && sessionUser.email.split("@")[0].length <= 12
      ? sessionUser.email.split("@")[0]
      : "我的账号");

  const toggleSaveCurrent = () => {
    setSavedWords((prev) =>
      prev.includes(currentWord.key)
        ? prev.filter((w) => w !== currentWord.key)
        : [...prev, currentWord.key]
    );
  };

  const speakCurrent = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(currentWord.key);
      u.lang = "en-US";
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore audio errors
    }
  };

  const scrollToFeatures = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("features")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-white text-[#1d1d1f] flex flex-col">
      {/* Top navigation */}
      <header className="sticky top-0 z-30 apple-glass border-b border-black/[0.06]">
        <div className="max-w-[1024px] mx-auto h-14 px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-7 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <span className="w-7 h-7 rounded-[8px] bg-[#1d1d1f] text-white flex items-center justify-center">
                <BookOpen className="w-4 h-4" strokeWidth={2.2} />
              </span>
              <span className="font-semibold text-[15px] tracking-[-0.02em]">
                LexiTrace
              </span>
            </Link>
            <nav
              aria-label="主导航"
              className="hidden md:flex items-center gap-6 text-[13px] text-[#6e6e73]"
            >
              <a
                href="#features"
                onClick={scrollToFeatures}
                className="hover:text-[#1d1d1f] transition-colors"
              >
                功能
              </a>
              <Link
                href="/app?tab=library"
                className="hover:text-[#1d1d1f] transition-colors"
              >
                文库
              </Link>
              <Link
                href="/whats-new"
                className="hover:text-[#1d1d1f] transition-colors"
              >
                更新说明
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {sessionUser ? (
              <Link
                href="/app"
                className="max-w-[140px] truncate px-2 py-1 rounded-lg text-[13px] text-[#3a3a3e] hover:text-[#0071E3] transition-colors"
                title={sessionUser.email || undefined}
              >
                {loggedInLabel}
              </Link>
            ) : (
              <Link
                href="/app?auth=login"
                className="px-2.5 py-1.5 rounded-lg text-[13px] text-[#3a3a3e] hover:text-[#0071E3] transition-colors"
              >
                登录
              </Link>
            )}
            <Link
              href="/app"
              className="apple-btn-primary !py-1.5 !px-4 !text-[12.5px]"
            >
              {sessionUser ? "进入工作台" : "开始阅读"}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="bg-white pt-12 pb-8 sm:pt-14 sm:pb-8 px-5 text-center">
          <h1 className="text-[38px] sm:text-[54px] lg:text-[60px] font-semibold tracking-[-0.035em] leading-[1.1] text-[#1d1d1f] text-balance">
            把英文读透，<br className="sm:hidden" />
            把生词留住。
          </h1>
          <p className="mt-4 text-[16px] sm:text-[18px] leading-[1.55] text-[#6e6e73] max-w-[680px] mx-auto">
            点一下单词看释义，顺手收进生词本。读过的文章与划线，随时都能找回来。
          </p>
          <div className="mt-7 flex items-center justify-center gap-7 flex-wrap">
            <Link
              href="/app"
              className="apple-btn-primary !h-11 !px-7 !text-[15px]"
            >
              {sessionUser ? "进入工作台" : "开始阅读"}
            </Link>
            <a
              href="#features"
              onClick={scrollToFeatures}
              className="inline-flex items-center gap-0.5 text-[15px] text-[#0071E3] hover:underline"
            >
              了解功能
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>
          <p className="mt-4 text-[12.5px] text-[#86868b]">
            无需登录即可使用 ·{" "}
            <Link
              href="/app?auth=register"
              className="text-[#0071E3] hover:underline"
            >
              注册账号多端同步
            </Link>
          </p>
        </section>

        {/* Interactive product preview */}
        <section className="bg-white pb-14 sm:pb-20 px-4 sm:px-8">
          <div className="max-w-[1024px] mx-auto rounded-[24px] bg-[#F5F5F7] p-3 sm:p-5 border border-black/[0.05]">
            <div className="rounded-[16px] bg-white border border-black/[0.07] shadow-[0_18px_50px_rgba(0,0,0,0.08)] overflow-hidden">
              {/* Window chrome */}
              <div className="h-9 px-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#d5d5da]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#d5d5da]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#d5d5da]" />
                </div>
                <span className="text-[12px] font-medium text-[#6e6e73] truncate px-3">
                  The Quiet Art of Noticing
                </span>
                <span className="text-[11px] text-[#98989f] font-medium w-8 text-right">
                  Aa
                </span>
              </div>

              <div className="flex flex-col md:flex-row">
                {/* Mock sidebar (visual chrome only) */}
                <div
                  aria-hidden="true"
                  className="hidden lg:flex w-[188px] shrink-0 bg-[#F5F5F7] border-r border-black/[0.06] p-3 flex-col gap-1 select-none"
                >
                  <div className="px-2 pt-1 pb-2.5 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-[6px] bg-[#1d1d1f] text-white flex items-center justify-center">
                      <BookOpen className="w-3 h-3" />
                    </span>
                    <span className="text-[12px] font-semibold text-[#1d1d1f]">
                      LexiTrace
                    </span>
                  </div>
                  {[
                    { label: "阅读", icon: BookOpen, active: true, count: 0 },
                    { label: "文库", icon: Library, active: false, count: 3 },
                    {
                      label: "单词",
                      icon: BookA,
                      active: false,
                      count: savedWords.length,
                    },
                    { label: "复习", icon: RotateCcw, active: false, count: 0 },
                  ].map((row) => {
                    const Icon = row.icon;
                    return (
                      <div
                        key={row.label}
                        className={`flex items-center justify-between px-2.5 py-[6px] rounded-[8px] text-[12px] ${
                          row.active
                            ? "bg-black/[0.065] text-[#1d1d1f] font-medium"
                            : "text-[#3a3a3e]"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            className={`w-3.5 h-3.5 ${
                              row.active ? "text-[#1d1d1f]" : "text-[#6e6e73]"
                            }`}
                          />
                          {row.label}
                        </span>
                        {row.count > 0 && (
                          <span className="text-[11px] text-[#98989f] tabular-nums">
                            {row.count}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Article area */}
                <div className="flex-1 min-w-0 px-5 sm:px-8 py-6 sm:py-6">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <span className="text-[12px] text-[#86868b]">
                      随笔 · 1 分钟
                    </span>
                    <div className="apple-segmented" role="group" aria-label="原文或讲解">
                      <button
                        type="button"
                        data-active={!showGloss}
                        onClick={() => setShowGloss(false)}
                      >
                        原文
                      </button>
                      <button
                        type="button"
                        data-active={showGloss}
                        onClick={() => setShowGloss(true)}
                      >
                        讲解
                      </button>
                    </div>
                  </div>

                  <h2 className="font-serif-reading text-[22px] sm:text-[24px] font-semibold tracking-[-0.015em] text-[#1d1d1f] mb-4 leading-snug">
                    The Quiet Art of Noticing
                  </h2>

                  <p className="font-serif-reading text-[18px] sm:text-[19px] leading-[1.72] text-[#1d1d1f]">
                    {PARAGRAPH_TOKENS.map((tok, idx) => {
                      if (!tok.wordKey) return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
                      const selected = selectedWordKey === tok.wordKey;
                      const saved = savedWords.includes(tok.wordKey);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedWordKey(tok.wordKey!)}
                          className={`tap-word font-inherit text-inherit px-0.5 -mx-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 ${
                            saved ? "vocab-underline" : ""
                          } ${
                            selected
                              ? "bg-[#0071E3]/[0.13] rounded-[5px]"
                              : ""
                          }`}
                          aria-pressed={selected}
                          aria-label={`查看 ${tok.text} 释义`}
                          title={`查看 ${tok.text} 释义`}
                        >
                          {tok.text}
                        </button>
                      );
                    })}
                  </p>

                  {showGloss && (
                    <div className="mt-6 pt-5 border-t border-black/[0.07] text-[14px] leading-[1.85] text-[#3a3a3e]">
                      <p className="text-[11.5px] font-medium text-[#86868b] mb-1.5">
                        参考译文
                      </p>
                      我们的许多收获，并不只靠机缘巧合。更多时候，它来自刻意留出的专注：愿意在一句好文字前停下来，体会它细微的意味，再顺着一点好奇心的线头往下走，直到遇见意想不到的东西。
                    </div>
                  )}

                  <div className="mt-5 pt-3 border-t border-black/[0.06] flex items-center justify-between gap-3 text-[12px] text-[#86868b]">
                    <span>
                      生词{" "}
                      <span className="font-medium text-[#3a3a3e] tabular-nums">
                        {savedWords.length}
                      </span>{" "}
                      个
                    </span>
                    <span className="text-[11.5px] text-[#98989f]">
                      点击正文中的单词试试
                    </span>
                  </div>
                </div>

                {/* Word card */}
                <div className="w-full md:w-[268px] shrink-0 border-t md:border-t-0 md:border-l border-black/[0.06] bg-white p-6 flex flex-col">
                  <div className="text-[11.5px] text-[#86868b]">单词卡</div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <h3 className="font-serif-reading text-[26px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">
                      {currentWord.key}
                    </h3>
                    <button
                      type="button"
                      onClick={speakCurrent}
                      className="apple-icon-btn !w-8 !h-8"
                      aria-label={`朗读 ${currentWord.key}`}
                      title="朗读单词"
                    >
                      <Volume2 className="w-4 h-4 text-[#0071E3]" />
                    </button>
                  </div>
                  <div className="text-[13px] text-[#6e6e73] mt-0.5">
                    {currentWord.phonetic}
                  </div>

                  <div className="my-4 h-px bg-black/[0.06]" />

                  <div className="text-[14px] leading-relaxed text-[#1d1d1f]">
                    <span className="font-serif-reading text-[#6e6e73] mr-1.5 italic">
                      {currentWord.pos}
                    </span>
                    {currentWord.meaning}
                  </div>

                  <div className="mt-auto pt-6">
                    <button
                      type="button"
                      onClick={toggleSaveCurrent}
                      className={
                        isCurrentSaved
                          ? "apple-btn w-full !py-2"
                          : "apple-btn-primary w-full !py-2"
                      }
                    >
                      {isCurrentSaved ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#0071E3]" />
                          已在生词本
                        </>
                      ) : (
                        "加入生词本"
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-4 text-center text-[12px] text-[#86868b]">
              可交互预览 · 试试切换单词、点「加入生词本」或切到「讲解」
            </p>
          </div>
        </section>

        {/* Features */}
        <section
          id="features"
          className="bg-[#F5F5F7] py-20 sm:py-24 px-5 sm:px-8 border-t border-black/[0.04]"
        >
          <div className="max-w-[1024px] mx-auto">
            <h2 className="text-center text-[28px] sm:text-[38px] font-semibold tracking-[-0.025em] leading-tight text-[#1d1d1f] text-balance">
              专注阅读本身。
            </h2>

            <div className="mt-12 grid sm:grid-cols-3 gap-5">
              {[
                {
                  icon: MousePointerClick,
                  title: "点词即查，视线不用离开",
                  body: "点击正文任意单词立即显示释义与音标。查过的词自动留下标记，重读时一眼认出。",
                },
                {
                  icon: BookA,
                  title: "生词与划线，自动归拢",
                  body: "收藏的单词、划线的句子和写下的笔记各归其位，按间隔重复安排复习，不用再抄一遍。",
                },
                {
                  icon: Cloud,
                  title: "数据归你，接口随你",
                  body: "不登录就存在本机，登录后文章、学习记录与 AI 接口一起同步。接口可保存多套配置随时切换，换设备也能用。",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="bg-white rounded-[20px] p-7 border border-black/[0.05]"
                  >
                    <div className="w-10 h-10 rounded-[12px] bg-[#F5F5F7] flex items-center justify-center text-[#1d1d1f]">
                      <Icon className="w-5 h-5" strokeWidth={1.9} />
                    </div>
                    <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.01em] text-[#1d1d1f]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-[1.7] text-[#6e6e73]">
                      {item.body}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 rounded-[18px] bg-white border border-black/[0.05] px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-[14px] font-semibold text-[#1d1d1f]">
                  把想读的东西放进来
                </div>
                <p className="mt-1 text-[12.5px] text-[#6e6e73] leading-relaxed">
                  网页链接、HTML、PDF、Markdown 文件、直接粘贴，或用浏览器插件一键剪藏。
                </p>
              </div>
              <Link
                href="/app?tab=library"
                className="inline-flex items-center gap-0.5 text-[13.5px] text-[#0071E3] hover:underline shrink-0"
              >
                去文库导入
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="bg-white py-20 sm:py-24 px-5 text-center">
          <h2 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.025em] text-[#1d1d1f] text-balance">
            现在，读点好东西。
          </h2>
          <div className="mt-7 flex items-center justify-center gap-3 flex-wrap">
            <Link
              href="/app"
              className="apple-btn-primary !h-10 !px-6 !text-[14px]"
            >
              {sessionUser ? "继续阅读" : "开始阅读"}
            </Link>
            {!sessionUser && (
              <Link
                href="/app?auth=register"
                className="apple-btn !h-10 !px-5 !text-[14px]"
              >
                注册账号
              </Link>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-black/[0.06] py-7 px-5 sm:px-8">
        <div className="max-w-[1024px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-[#86868b]">
          <span>LexiTrace · 英文精读与个人知识库</span>
          <div className="flex items-center gap-5">
            <Link href="/app" className="hover:text-[#1d1d1f] transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1">
              工作台
            </Link>
            <Link
              href="/whats-new"
              className="hover:text-[#1d1d1f] transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1"
            >
              更新说明
            </Link>
            <Link
              href="/whats-new"
              className="hover:text-[#1d1d1f] transition-colors motion-reduce:transition-none tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded px-1"
            >
              v{APP_VERSION}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
