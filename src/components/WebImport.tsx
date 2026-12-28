"use client";

import { useEffect, useRef, useState } from "react";
import { FileCode2, Globe, Loader2, X } from "lucide-react";
import { cleanTags, INDUSTRY_CATEGORIES, inferAutoTags, inferDocumentCategory } from "@/lib/doc-meta";
import type { WebArticle } from "@/lib/html-import";
import { parseImageParagraph, sanitizeImageCaption } from "@/lib/media-blocks";
import { normalizePublishedAt } from "@/lib/publish-date";
import type { DocumentItem } from "@/lib/types";

type Props = {
  mode: "url" | "html";
  initialFile?: File | null;
  onResetFile?: () => void;
  onSave: (doc: DocumentItem) => void;
};

export function WebImport({ mode, initialFile, onResetFile, onSave }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [url, setUrl] = useState("");
  const [via, setVia] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [article, setArticle] = useState<WebArticle>();
  const [publishedAt, setPublishedAt] = useState("");
  const [tags, setTags] = useState("");
  const [category, setCategory] = useState("auto");
  const [plain, setPlain] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (mode === "html" && initialFile) {
      void extract(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialFile]);

  async function extract(file?: File) {
    if (busy) return;
    setError("");
    setBusy(true);
    setVia("");
    setArticle(undefined);
    setPublishedAt("");
    setPlain(null);
    setCategory("auto");
    const request = new AbortController();
    controller.current = request;
    try {
      let data: WebArticle;
      if (file) {
        if (!/\.html?$/i.test(file.name)) throw new Error("请选择 .html 或 .htm 文件。");
        if (file.size > 8 * 1024 * 1024) throw new Error("文件超过 8 MB，请精简后重试。");
        const { decodePage, parseHtmlArticle } = await import("@/lib/html-import");
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (request.signal.aborted) return;
        data = parseHtmlArticle(decodePage(bytes), { fileName: file.name });
      } else {
        const response = await fetch("/api/import-url", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: url.trim() }), signal: request.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "网页提取失败");
        data = result;
        setVia(result.via === "relay" ? "海外节点提取" : "本站提取");
      }
      setTags(inferAutoTags(data.title, sample(data)).join(", "));
      setPublishedAt(data.publishedAt || data.meta?.publishedAt || "");
      setArticle(data);
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : "提取失败");
    } finally {
      setBusy(false);
    }
  }

  function sample(data: WebArticle) {
    return data.paragraphs.filter(p => !p.startsWith("[图片]\n")).slice(0, 30).join(" ");
  }

  function save() {
    if (!article || !article.title.trim()) return;
    const now = new Date().toISOString();
    const paragraphs = plain === null ? article.paragraphs : plain.split(/\n+/).map(p => p.trim()).filter(Boolean);
    const title = article.title.trim();
    const normDate = normalizePublishedAt(publishedAt);
    const baseMeta = plain === null ? { ...article.meta } : { htmlFileName: article.meta.htmlFileName };
    if (normDate) baseMeta.publishedAt = normDate;
    else delete baseMeta.publishedAt;
    onSave({
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: "article", status: "unread", bookmarked: false, createdAt: now, updatedAt: now,
      title, author: article.author?.trim() || undefined, sourceUrl: article.sourceUrl,
      paragraphs, tags: cleanTags(tags),
      meta: {
        ...baseMeta,
        contentType: "article",
        category: category !== "auto" ? category : inferDocumentCategory(title, plain ?? sample(article)),
      },
    });
  }

  return <div className="space-y-4">
    {mode === "url" ? (
      <form onSubmit={e => { e.preventDefault(); if (url.trim()) void extract(); }}>
        <label htmlFor="article-url" className="font-medium">网页链接</label>
        <div className="flex items-center gap-2 mt-2">
          <div className="relative flex-1 min-w-0">
            <Globe className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-[#86868b] pointer-events-none" />
            <input id="article-url" autoFocus value={url} disabled={busy} inputMode="url" autoComplete="url" spellCheck={false}
              onChange={e => { setUrl(e.target.value); setArticle(undefined); setError(""); }}
              onKeyDown={e => { if (e.key === "Escape" && url) { e.preventDefault(); setUrl(""); setArticle(undefined); setError(""); } }}
              placeholder="https://example.com/article" className="apple-input !pl-9 !pr-8" />
            {url && !busy && (
              <button type="button" onClick={() => { setUrl(""); setArticle(undefined); setError(""); }} aria-label="清空链接"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.06] transition-colors">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button type="submit" aria-busy={busy} disabled={busy || !url.trim()} className="apple-btn-primary">
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}提取正文
          </button>
        </div>
        {!article && url.trim() && !/^https?:\/\//i.test(url.trim()) && (
          <p className="text-[11.5px] text-[#86868b] mt-1.5" aria-live="polite">
            将自动补全协议：<span className="font-mono text-[#1d1d1f]">https://{url.trim()}</span>
          </p>
        )}
        {!article && <p className="text-xs text-[#6e6e73] mt-2">仅导入公开文章，部分网址会发送到海外节点提取。请勿粘贴含私人凭证的链接。</p>}
      </form>
    ) : (
      <>
        <input ref={fileInput} type="file" accept=".html,.htm,text/html" hidden onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void extract(file);
        }} />
        <button type="button" disabled={busy} onClick={() => (onResetFile ? onResetFile() : fileInput.current?.click())}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => {
            e.preventDefault(); setDrag(false);
            if (e.dataTransfer.files.length !== 1) { setError("请一次拖入一个 HTML 文件。"); return; }
            void extract(e.dataTransfer.files[0]);
          }}
          className={`w-full rounded-2xl border border-dashed flex items-center justify-center gap-3 px-3 ${article ? "py-3" : "py-8"} transition-colors ${drag ? "bg-[#0071E3]/[0.06] border-[#0071E3]" : "bg-[#F9F9FB] border-black/12 hover:bg-[#F5F5F7] hover:border-black/25"}`}>
          {busy ? <Loader2 className="size-5 animate-spin text-[#0071E3]" /> : <FileCode2 className="size-6 text-[#1d1d1f] opacity-75 shrink-0" />}
          <span className="min-w-0 text-left">
            <span className="block font-medium truncate">{article ? article.meta.htmlFileName : initialFile ? initialFile.name : "选择或拖入 HTML 文件"}</span>
            <span className="text-xs text-[#6e6e73]">{article || initialFile ? (onResetFile ? "点击返回重新选择文件" : "点击更换文件") : ".html / .htm · 最大 8 MB · 本地解析，仅保留内嵌图片"}</span>
          </span>
        </button>
      </>
    )}
    {error && <p role="alert" className="apple-alert-error text-[12.5px]">{error}</p>}
    {article && <>
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2">标题<input className="apple-input mt-1" value={article.title}
          onChange={e => setArticle({ ...article, title: e.target.value })} /></label>
        <label className="col-span-2 sm:col-span-1">作者<input className="apple-input mt-1" value={article.author || ""}
          onChange={e => setArticle({ ...article, author: e.target.value })} /></label>
        <label className="col-span-2 sm:col-span-1">发布日期<input className="apple-input mt-1" value={publishedAt}
          placeholder="如 2026-12-11（可选）"
          onChange={e => setPublishedAt(e.target.value)} /></label>
        <label className="col-span-2 sm:col-span-1">分类<select className="apple-input mt-1" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="auto">自动识别</option>
          {INDUSTRY_CATEGORIES.map(c => <option key={c}>{c}</option>)}
        </select></label>
        <label className="col-span-2 sm:col-span-1">标签<input className="apple-input mt-1" value={tags} placeholder="逗号分隔（可选）" onChange={e => setTags(e.target.value)} /></label>
      </div>
      <div>
        <div className="flex justify-between mb-2 items-center">
          <span className="tabular-nums">正文预览 · {article.paragraphs.length} 段{via && ` · ${via}`}</span>
          <button type="button" className="text-xs text-[#0071e3] hover:underline" onClick={() => setPlain(plain === null ? article.paragraphs.map(p => {
            const image = parseImageParagraph(p);
            return image ? sanitizeImageCaption(image.alt, image.url) : p.replace(/^\[(代码块|表格)\]\n/, "");
          }).join("\n\n") : null)}>{plain === null ? "转为纯文本编辑" : "恢复原格式"}</button>
        </div>
        {plain === null ? <div className="max-h-44 overflow-auto rounded-xl bg-[#f5f5f7] px-4 py-3 leading-relaxed break-words space-y-2">
          {article.paragraphs.slice(0, 60).map((p, idx) => {
            const image = parseImageParagraph(p);
            const heading = /^#{1,2} /.test(p);
            const caption = image ? sanitizeImageCaption(image.alt, image.url) : "";
            return <p key={idx} className={heading ? "font-semibold" : "whitespace-pre-wrap"}>{image ? "插图 · " + (caption || "图片") : p.replace(/^#{1,2} /, "")}</p>;
          })}
          {article.paragraphs.length > 60 && <p className="text-[#6e6e73] tabular-nums">仅预览前 60 段，保存后可阅读全文。</p>}
        </div> : <>
          <textarea aria-label="纯文本正文" className="apple-input" rows={6} value={plain} onChange={e => setPlain(e.target.value)} />
          <p className="text-xs text-[#6e6e73]">纯文本模式会移除插图及富文本格式。</p>
        </>}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={!article.title.trim() || (plain !== null && !plain.trim())} className="apple-btn-primary">保存并阅读</button>
      </div>
    </>}
  </div>;
}
