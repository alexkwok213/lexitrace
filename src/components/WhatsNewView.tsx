"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BookOpen, Check, Link2 } from "lucide-react";
import { APP_VERSION, CHANGELOG, normalizeVersionParam } from "@/lib/changelog";

export function WhatsNewView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeVersion = normalizeVersionParam(searchParams.get("v"));
  const activeRelease =
    CHANGELOG.find((r) => r.version === activeVersion) || CHANGELOG[0];
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem("lexitrace.lastSeenVersion", APP_VERSION);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSelectVersion = (version: string) => {
    router.push(`/whats-new?v=v${version}`, { scroll: true });
  };

  const handleCopyVersionLink = () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/whats-new?v=v${activeRelease.version}`;
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1d1d1f] flex flex-col">
      <header className="sticky top-0 z-30 apple-glass border-b border-black/[0.06]">
        <div className="max-w-5xl mx-auto h-14 px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <span className="w-7 h-7 rounded-[8px] bg-[#1d1d1f] text-white flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </span>
              <span className="font-semibold text-[15px] tracking-[-0.01em]">LexiTrace</span>
            </Link>
            <nav className="hidden sm:flex items-center gap-5 text-[13px] text-[#6e6e73]">
              <Link href="/app" className="hover:text-[#1d1d1f] transition-colors">
                阅读
              </Link>
              <Link href="/app?tab=library" className="hover:text-[#1d1d1f] transition-colors">
                文库
              </Link>
              <Link href="/whats-new" className="text-[#1d1d1f] font-medium">
                更新说明
              </Link>
            </nav>
          </div>

          <Link href="/app" className="apple-btn-primary !py-1.5 !px-4 !text-[12px]">
            打开 LexiTrace
          </Link>
        </div>
      </header>

      <div className="flex-1 w-full max-w-5xl mx-auto px-5 sm:px-8 pt-8 pb-20">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[12.5px] text-[#6e6e73] hover:text-[#1d1d1f] transition-colors mb-6"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          返回首页
        </Link>

        <div className="flex flex-col md:flex-row items-start gap-8">
          <nav
            aria-label="版本列表"
            className="w-full md:w-[176px] shrink-0 md:sticky md:top-20 flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0"
          >
            {CHANGELOG.map((rel) => {
              const active = rel.version === activeRelease.version;
              return (
                <button
                  key={rel.version}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => handleSelectVersion(rel.version)}
                  className={`shrink-0 md:w-full text-left px-3 py-2 rounded-xl text-[13px] transition-all active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 flex items-center justify-between gap-2 ${
                    active
                      ? "bg-black/[0.06] text-[#1d1d1f] font-semibold"
                      : "text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                  }`}
                >
                  <span className="tabular-nums">v{rel.version}</span>
                  {rel.version === APP_VERSION && (
                    <span className="text-[10.5px] text-[#0071E3] font-medium">最新</span>
                  )}
                </button>
              );
            })}
          </nav>

          <article className="apple-surface flex-1 min-w-0 w-full p-6 sm:p-10">
            <div className="flex flex-wrap items-baseline justify-between gap-3 pb-6 border-b border-black/[0.06]">
              <div>
                <div className="flex flex-wrap items-baseline gap-3">
                  <h1 className="text-[32px] font-semibold tracking-[-0.03em] tabular-nums">
                    v{activeRelease.version}
                  </h1>
                  <span className="text-[13px] text-[#86868b] tabular-nums">{activeRelease.dateLabel}</span>
                </div>
                <p className="text-[15px] text-[#3a3a3e] text-balance leading-relaxed mt-3 max-w-2xl">
                  {activeRelease.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyVersionLink}
                className="apple-btn !py-1.5 !px-3 !text-[12px] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
              >
                <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5">
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#0071E3]" aria-hidden="true" /> 已复制
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" /> 复制链接
                    </>
                  )}
                </span>
              </button>
            </div>

            <div className="mt-8 space-y-9">
              {activeRelease.sections.map((section) => (
                <section key={section.category} className="space-y-4">
                  <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-balance">
                    {section.category}
                  </h2>
                  <ul className="space-y-4">
                    {section.items.map((item) => (
                      <li
                        key={item.title}
                        className="pl-4 border-l-2 border-black/[0.08] space-y-1.5"
                      >
                        <div className="text-[14px] font-medium text-[#1d1d1f]">{item.title}</div>
                        {item.details && item.details.length > 0 && (
                          <ul className="space-y-1 text-[13px] text-[#6e6e73] leading-relaxed">
                            {item.details.map((detail, idx) => (
                              <li key={idx}>{detail}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <div className="mt-12 pt-6 border-t border-black/[0.06] flex items-center justify-between text-[12.5px]">
              <div>
                {(() => {
                  const idx = CHANGELOG.findIndex((r) => r.version === activeRelease.version);
                  const newer = idx > 0 ? CHANGELOG[idx - 1] : null;
                  return newer ? (
                    <button
                      type="button"
                      onClick={() => handleSelectVersion(newer.version)}
                      className="text-[#0071E3] hover:underline"
                    >
                      ← v{newer.version}
                    </button>
                  ) : null;
                })()}
              </div>
              <div>
                {(() => {
                  const idx = CHANGELOG.findIndex((r) => r.version === activeRelease.version);
                  const older =
                    idx >= 0 && idx < CHANGELOG.length - 1 ? CHANGELOG[idx + 1] : null;
                  return older ? (
                    <button
                      type="button"
                      onClick={() => handleSelectVersion(older.version)}
                      className="text-[#0071E3] hover:underline"
                    >
                      v{older.version} →
                    </button>
                  ) : null;
                })()}
              </div>
            </div>
          </article>
        </div>
      </div>

      <footer className="border-t border-black/[0.06]">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#86868b]">
          <span>LexiTrace · 英文精读</span>
          <span className="tabular-nums">v{APP_VERSION}</span>
        </div>
      </footer>
    </div>
  );
}
