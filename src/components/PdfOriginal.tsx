"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist";
import type { DocumentItem, HighlightItem } from "@/lib/types";
import { mapPdfText, type PdfPoint } from "@/lib/pdf-position";
import { sanitizeHighlightMark } from "@/lib/highlight-marks";
import { fetchPdf, pdfFingerprint, pdfSource } from "@/lib/pdf-source";
import styles from "./PdfOriginal.module.css";

interface Props {
  doc: DocumentItem;
  sourceKey: string;
  userId?: string | null;
  onSync: (uid: string, docId: string, hash: string, file: Blob) => Promise<void>;
  startPage: number;
  startIndex: number;
  target?: { page: number; index: number };
  highlights: HighlightItem[];
  onDismiss: () => void;
  onPosition: (page: number, index: number | undefined, text: string) => void;
  onSelect: (index: number, start: number, end: number, rect: DOMRect, tap: boolean) => void;
  notice: (text: string) => void;
}

export function PdfOriginal({ doc, sourceKey, userId, onSync, startPage, startIndex, target, highlights, onPosition, onSelect, onDismiss, notice }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [replacement, setReplacement] = useState<File>();
  const [retry, setRetry] = useState(0);
  const [syncState, setSyncState] = useState<"syncing" | "saved" | "failed">();
  const [message, setMessage] = useState("正在读取原版…");
  const [page, setPage] = useState(startPage);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [points, setPoints] = useState<(PdfPoint | undefined)[]>([]);
  const pane = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pending = useRef({ page: target?.page ?? startPage, index: target?.index ?? startIndex });
  const handled = useRef<Props["target"]>(undefined);
  const pageText = useRef("");
  const position = useRef(onPosition);
  position.current = onPosition;

  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      setMessage("正在读取原版…");
      setPdf(undefined);
      const expected = doc.meta?.pdfHash ?? doc.meta?.pdfSourceHash;
      let file: Blob | undefined = replacement ?? await pdfSource(sourceKey).catch(() => undefined);
      if (cancelled) return;
      const remote = !file && userId && expected;
      if (remote) {
        setMessage("正在下载原版…");
        try {
          file = await fetchPdf(userId, expected);
        } catch {
          if (!cancelled) setMessage("云端原件暂时无法完整下载，请稍后重试，或关联本机文件。");
          return;
        }
      }
      if (cancelled) return;
      if (!file) {
        setMessage("尚未找到原 PDF。关联一次原文件后即可按原页阅读，已有精读内容和笔记会保留。");
        return;
      }
      const lib = await import("pdfjs-dist");
      lib.GlobalWorkerOptions.workerSrc ||= "/pdf.worker.min.mjs";
      const data = await file.arrayBuffer();
      const hash = await pdfFingerprint(data);
      if (expected && hash !== expected) {
        if (!cancelled) setMessage("文件与导入时的 PDF 不一致，请选择当时的原文件。已有标注不会改变。");
        return;
      }
      if (cancelled) return;
      task = lib.getDocument({ data: new Uint8Array(data), useSystemFonts: false });
      const opened = await task.promise;
      if (cancelled) return;
      let target = Math.max(1, Math.min(pending.current.page, opened.numPages));
      const startIndex = pending.current.index;
      if (replacement && !expected) {
        // Old imports have no fingerprint. Check actual text before linking a file.
        const first = doc.meta?.pdfPages?.[0] ?? doc.meta?.chapters?.[0]?.pageStart ?? 1;
        let matched = false;
        for (let n = first; n <= Math.min(first + 5, opened.numPages); n++) {
          if (cancelled) return;
          const sheet = await opened.getPage(n);
          const content = await sheet.getTextContent();
          sheet.cleanup();
          const raw = content.items.map(item => "str" in item ? item.str : "").join("");
          if (mapPdfText(doc, n, raw).filter(Boolean).length >= 20) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          if (!cancelled) setMessage("没有匹配到这份文档的正文，请检查原 PDF。");
          return;
        }
      }
      // Older imports only saved a chapter range. Locate the current passage inside that range.
      if (!doc.meta?.pdfPages && startIndex > 0) {
        const key = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
        // Short titles often occur twice, first in the printed table of contents.
        const nearby = doc.paragraphs.slice(startIndex, startIndex + 4);
        const passage = nearby.find(p => p.length >= 36 && !p.startsWith("#") && !p.startsWith("[图片]"));
        const sample = key((passage ?? nearby[0] ?? "").replace(/^#{1,3} /, "")).slice(0, 32);
        const end = doc.meta?.chapters?.find(c => c.pageStart === target)?.pageEnd ?? target;
        for (let n = target; sample.length >= 8 && n <= Math.min(end, opened.numPages, target + 30); n++) {
          if (cancelled) return;
          const sheet = await opened.getPage(n);
          const content = await sheet.getTextContent();
          sheet.cleanup();
          if (key(content.items.map(item => "str" in item ? item.str : "").join("")).includes(sample)) {
            target = n;
            break;
          }
        }
      }
      if (cancelled) return;
      pending.current.page = target;
      setPage(target);
      setPdf(opened);
      setMessage("");
      if (replacement || remote) {
        await pdfSource(sourceKey, file).catch(() => notice("未能缓存原件，下次打开可能需要重新下载或关联"));
      }
      if (remote) {
        if (!cancelled) setSyncState("saved");
      } else if (userId) {
        if (!cancelled) setSyncState("syncing");
        try {
          await onSync(userId, doc.id, hash, file);
          if (!cancelled) setSyncState("saved");
        } catch {
          if (!cancelled) setSyncState("failed");
        }
      }
    }
    load().catch((err: unknown) => {
      if (cancelled) return;
      console.warn("[PdfOriginal] load failed:", err);
      const name = err && typeof err === "object" && "name" in err ? String((err as { name?: unknown }).name) : "";
      const msg = err instanceof Error ? err.message : String(err || "");
      if (name === "PasswordException" || /password/i.test(msg)) {
        setMessage("该 PDF 已加密，请先解除密码保护后再关联。");
      } else if (name === "NotReadableError" || /could not be read|permission/i.test(msg)) {
        setMessage("本机缓存的原 PDF 文件已失效，请重新点击下方按钮关联原 PDF。");
      } else if (/worker|fetch|network|loading chunk/i.test(msg)) {
        setMessage("PDF 渲染组件加载失败，请刷新页面后重试。");
      } else {
        setMessage("无法打开原版 PDF，请重新关联可读取的未加密 PDF 或刷新重试。");
      }
    });
    return () => { cancelled = true; void task?.destroy(); };
  }, [replacement, sourceKey, retry]);

  useEffect(() => {
    if (!pane.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(pane.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf) {
      pending.current = target ? { ...target } : { page: startPage, index: startIndex };
      return;
    }
    if (!target || target.page > pdf.numPages) return;
    pending.current = target;
    setPage(target.page);
  }, [target]);

  useEffect(() => {
    const host = paper.current;
    if (!host) return;
    if (!pdf || !width) { host.replaceChildren(); return; }
    let stopped = false;
    let render: RenderTask | undefined;
    let text: TextLayer | undefined;
    setPoints([]);
    host.replaceChildren();
    async function draw() {
      const lib = await import("pdfjs-dist");
      const sheet = await pdf!.getPage(page);
      if (stopped) return;
      const content = await sheet.getTextContent();
      if (stopped) return;
      const original = sheet.getViewport({ scale: 1 });
      const scale = Math.min(width, 960) * zoom / original.width;
      const viewport = sheet.getViewport({ scale });
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(8000000 / (viewport.width * viewport.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width * ratio);
      canvas.height = Math.ceil(viewport.height * ratio);
      const layer = document.createElement("div");
      layer.className = styles.layer;
      layer.style.setProperty("--total-scale-factor", String(scale));
      host!.style.width = viewport.width + "px";
      host!.style.height = viewport.height + "px";
      host!.replaceChildren(canvas, layer);
      render = sheet.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      text = new lib.TextLayer({ container: layer, viewport, textContentSource: content });
      await Promise.all([render.promise, text.render()]);
      if (stopped) return;
      sheet.cleanup();
      const mapped = mapPdfText(doc, page, layer.textContent ?? "");
      setPoints(mapped);
      pageText.current = content.items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "").join("");
    }
    draw().catch(() => { if (!stopped) setMessage("本页加载失败，请翻页或重新关联 PDF。"); });
    return () => {
      stopped = true;
      render?.cancel();
      text?.cancel();
      paper.current?.querySelectorAll("canvas").forEach((c) => {
        c.width = 0;
        c.height = 0;
      });
    };
  }, [pdf, width, zoom, page, doc.paragraphs]);

  useEffect(() => {
    if (!pdf || !paper.current || pending.current.page !== page || !paper.current.querySelector("canvas")) return;
    // Resizing the sidebar or zooming redraws the page without moving the reader.
    if (handled.current === pending.current) return;
    handled.current = pending.current;
    const wanted = pending.current.index;
    const offset = wanted > 0 ? points.findIndex(p => p?.index === wanted) : -1;
    if (offset >= 0) {
      const walker = document.createTreeWalker(paper.current, NodeFilter.SHOW_TEXT);
      let end = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        end += node.textContent?.length ?? 0;
        if (end > offset) {
          node.parentElement?.scrollIntoView({ block: "center", inline: "nearest" });
          break;
        }
      }
    }
    const first = doc.meta?.pdfPages?.indexOf(page) ?? -1;
    const index = wanted >= 0 ? wanted : first >= 0 ? first : points.find(Boolean)?.index;
    position.current(page, index, pageText.current);
  }, [points, target]);

  useEffect(() => {
    if (!CSS.highlights || !paper.current || !points.length || !highlights.length) return;
    const groups = new Map<string, Highlight>();
    const sheet = document.createElement("style");
    document.head.append(sheet);
    const walker = document.createTreeWalker(paper.current, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const len = node.textContent?.length ?? 0;
      for (const h of highlights) {
        let start = -1, end = -1;
        for (let i = 0; i < len; i++) {
          const pt = points[offset + i];
          if (!pt || h.paragraphIndex !== pt.index || h.startOffset > pt.offset || h.endOffset <= pt.offset) continue;
          if (start < 0) start = i;
          end = i + 1;
        }
        if (start < 0) continue;
        const range = new Range();
        range.setStart(node, start);
        range.setEnd(node, end);
        const mark = sanitizeHighlightMark(doc.meta?.highlightMarks?.[h.id]);
        const color = mark?.color ?? "#df9d17";
        const style = mark?.style ?? "underline";
        const rule = style === "highlight" ? "background-color:" + color + "66"
          : "text-decoration:" + (style === "strike" ? "line-through" : "underline") +
            (style === "wavy" ? " wavy " : " solid ") + color;
        const name = "lexitrace-pdf-" + style + color.slice(1);
        if (!groups.has(name)) {
          sheet.sheet?.insertRule("::highlight(" + name + "){" + rule + "}");
          groups.set(name, new Highlight());
        }
        groups.get(name)!.add(range);
      }
      offset += len;
    }
    groups.forEach((marks, name) => CSS.highlights.set(name, marks));
    return () => {
      sheet.remove();
      groups.forEach((_, name) => CSS.highlights.delete(name));
    };
  }, [highlights, points, doc.meta?.highlightMarks]);

  function select(e: React.MouseEvent<HTMLDivElement>) {
    const selection = window.getSelection();
    const tap = !selection || selection.isCollapsed;
    if (tap && !(e.target as HTMLElement).closest("span")) {
      onDismiss();
      return;
    }
    const caret = tap && document.caretPositionFromPoint?.(e.clientX, e.clientY);
    const range = tap ? (caret ? new Range() : document.caretRangeFromPoint?.(e.clientX, e.clientY)) : selection.getRangeAt(0);
    if (caret && range) {
      range.setStart(caret.offsetNode, caret.offset);
      range.collapse(true);
    }
    if (!range || !paper.current?.contains(range.commonAncestorContainer)) return;
    const before = new Range();
    before.selectNodeContents(paper.current);
    before.setEnd(range.startContainer, range.startOffset);
    const start = before.toString().length;
    const selected = points.slice(start, start + Math.max(1, range.toString().length)).filter((pt): pt is PdfPoint => !!pt);
    const a = selected[0] ?? (tap ? points[start - 1] : undefined);
    const b = selected.at(-1) ?? a;
    if (!a || !b || a.index !== b.index) {
      if (!tap) notice("请在同一段已识别的正文内划选");
      return;
    }
    let left = a.offset, right = b.offset + 1;
    if (tap) {
      const para = doc.paragraphs[a.index];
      if (!/[a-z]/i.test(para[left])) return;
      while (left > 0 && /[a-z’'-]/i.test(para[left - 1])) left--;
      while (right < para.length && /[a-z’'-]/i.test(para[right])) right++;
    }
    onSelect(a.index, left, right, range.getBoundingClientRect(), tap);
  }

  function turn(n: number) {
    if (!pdf || n < 1 || n > pdf.numPages || n === page) return;
    setMessage("");
    pending.current = { page: n, index: -1 };
    onDismiss();
    setPage(n);
    pane.current?.scrollTo(0, 0);
  }

  useEffect(() => {
    if (!pdf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.key === "ArrowLeft" || e.key === "[") && page > 1) {
        e.preventDefault();
        turn(page - 1);
      } else if ((e.key === "ArrowRight" || e.key === "]") && page < pdf.numPages) {
        e.preventDefault();
        turn(page + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, page]);

  return <>
    <input aria-label="选择原 PDF" ref={picker} type="file" hidden accept="application/pdf,.pdf" onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) setReplacement(file);
    }} />
    {pdf && <nav aria-label="原版分页" className="flex flex-wrap items-center justify-center gap-1.5 border-b border-current/10 px-3 py-2 text-xs tabular-nums max-[360px]:gap-0 max-[360px]:px-1">
      <button type="button" disabled={page <= 1} className="rounded-lg px-2.5 py-1 hover:bg-current/[0.07] disabled:opacity-35 disabled:cursor-not-allowed transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 whitespace-nowrap" onClick={() => turn(page - 1)}>上一页</button>
      <form key={page} className="inline-flex items-center gap-1.5" onSubmit={e => { e.preventDefault(); turn(Number(new FormData(e.currentTarget).get("page"))); }}>
        <input name="page" aria-label="PDF 页码" type="number" inputMode="numeric" min={1} max={pdf.numPages} required defaultValue={page}
          onFocus={e => e.target.select()} onBlur={e => { e.target.value = String(page); }}
          className="w-14 rounded-lg border border-current/15 bg-transparent py-1 text-center tabular-nums focus:outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/25 transition-colors" />
        <span className="opacity-60">/ {pdf.numPages}</span>
      </form>
      <button type="button" disabled={page >= pdf.numPages} className="rounded-lg px-2.5 py-1 hover:bg-current/[0.07] disabled:opacity-35 disabled:cursor-not-allowed transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 whitespace-nowrap" onClick={() => turn(page + 1)}>下一页</button>
      <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-current/15" />
      <button type="button" aria-label="缩小" className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-sm hover:bg-current/[0.07] transition-all active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}>−</button>
      <button type="button" title="适应页宽" aria-label="重置缩放为适应页宽" className="rounded-lg px-2 py-1 hover:bg-current/[0.07] transition-all active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 whitespace-nowrap" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" aria-label="放大" className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-sm hover:bg-current/[0.07] transition-all active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" onClick={() => setZoom(Math.min(3, zoom + 0.25))}>＋</button>
      {userId && syncState && (syncState === "failed"
        ? <button className="font-medium underline underline-offset-2" onClick={() => setRetry(n => n + 1)}>原件未同步，重试</button>
        : <span className="opacity-60 max-sm:sr-only" role="status">{syncState === "saved" ? "原件已同步" : "正在同步原件…"}</span>)}
    </nav>}
    <div className="min-h-0 flex-1 overflow-auto bg-current/[0.04]" aria-label="原版 PDF 阅读区" ref={pane}>
      {message && <div className="mx-auto max-w-md p-8 text-center text-sm leading-6">{message}
        {!message.startsWith("正在") && <div>
          <p className="mt-2 text-xs opacity-70">{userId ? "关联的原件会同步到你的账号。" : "访客原件只保存在当前浏览器。"}也可以切换到精读继续阅读。</p>
          <button type="button" className="apple-btn-primary mt-4" onClick={() => picker.current?.click()}>关联原 PDF</button>
          {userId && <button className="ml-4" onClick={() => { setReplacement(undefined); setRetry(n => n + 1); }}>重新读取</button>}
        </div>}
      </div>}
      <div ref={paper} className={styles.page} onMouseUp={select} />
    </div>
  </>;
}
