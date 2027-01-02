"use client";

import { countEnglishWordsInParagraphs } from "@/lib/reader-stats";
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  LayoutGrid,
  List,
  ArrowUp,
  ArrowDown,
  Search,
  Bookmark,
  ExternalLink,
  Globe,
  FileText,
  Loader2,
  X,
  Trash2,
  FolderSync,
  RefreshCw,
  FolderUp,
  FileUp,
  CheckSquare,
  Square,
  AlertTriangle,
  Puzzle,
  Check,
  BookOpen,
  Pencil,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { extractImageRefsFromMarkdown } from "@/lib/markdown";
import { fileToCompressedDataUrl } from "@/lib/image-client";
import { pdfFingerprint } from "@/lib/pdf-source";
import { extractPdfInBrowser, type ExtractedPdfBook } from "@/lib/pdf-client";
import { parsePageRanges, splitPdfPagesIntoChapters, type PdfSplitMode } from "@/lib/pdf-parser";
import {
  INDUSTRY_CATEGORIES,
  buildBookFromChapterDrafts,
  cleanTags,
  inferAutoTags,
  formatImportTime,
  getCleanCardSubtitle,
  getDocCategory,
  getDocContentType,
  inferDocumentCategory,
} from "@/lib/doc-meta";
import { formatPublishedAt, normalizePublishedAt } from "@/lib/publish-date";
import { LibraryList, fileType, progressValue, type LibrarySort } from "./LibraryList";
import { WebImport } from "./WebImport";
import { useConfirm } from "./ConfirmDialog";
import { findLearningVocabInDoc, type DocLearningVocabMatch } from "@/lib/knowledge-links";
import type {
  DocumentItem,
  HighlightItem,
  LookupHistoryItem,
  ReadingProgress,
  VocabCard,
} from "@/lib/types";

interface LibraryViewProps {
  documents: DocumentItem[];
  highlights: HighlightItem[];
  vocabCards?: VocabCard[];
  lookupHistory: LookupHistoryItem[];
  readingProgress: Record<string, ReadingProgress>;
  onOpenDoc: (docId: string) => void;
  onAddDoc: (doc: DocumentItem) => void;
  onImportPdf: (docs: DocumentItem[], file?: File) => Promise<boolean>;
  onMergeImported: (payload: {
    imported?: DocumentItem[];
    updated?: DocumentItem[];
  }) => void;
  onUpdateDoc: (docId: string, patch: Partial<DocumentItem>) => void;
  onDeleteDocs: (ids: string[]) => void;
  onBookmarkDocs: (ids: string[], bookmarked: boolean) => void;
  onToggleBookmark: (docId: string) => void;
  onRefreshCloud?: () => Promise<void>;
  canSyncLocalFolder?: boolean;
  openImportSignal?: number;
  initialCategoryFilter?: { category: string; nonce: number } | null;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const MAX_BUNDLE_CHARS = 2_600_000;

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function dirnamePosix(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? "" : p.slice(0, idx);
}

function basenamePosix(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? p : p.slice(idx + 1);
}

function joinPosix(dir: string, rel: string): string {
  const parts = `${dir ? `${dir}/` : ""}${rel}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length > 0) out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join("/");
}

export function LibraryView({
  documents,
  highlights,
  vocabCards = [],
  lookupHistory,
  readingProgress,
  onOpenDoc,
  onAddDoc,
  onImportPdf,
  onMergeImported,
  onUpdateDoc,
  onDeleteDocs,
  onBookmarkDocs,
  onToggleBookmark,
  onRefreshCloud,
  canSyncLocalFolder = false,
  openImportSignal = 0,
  initialCategoryFilter = null,
}: LibraryViewProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<"all" | "book" | "article" | "ai_note" | "bookmarked">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [reinforceOnly, setReinforceOnly] = useState(false);
  const [sortBy, setSortBy] = useState<LibrarySort>("imported");
  const [ascending, setAscending] = useState(false);
  const [format, setFormat] = useState("all");
  const [view, setView] = useState<"list" | "grid">(() =>
    typeof window !== "undefined" && window.localStorage.getItem("lexitrace.libraryView") === "grid" ? "grid" : "list"
  );
  const changeView = (next: "list" | "grid") => {
    setView(next);
    try { window.localStorage.setItem("lexitrace.libraryView", next); } catch { /* session only */ }
  };
  const sortByField = (field: LibrarySort) => {
    setAscending(field === sortBy ? !ascending : field === "title" || field === "category");
    setSortBy(field);
  };
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAuthor, setEditAuthor] = useState("");
  const [editPublishedAt, setEditPublishedAt] = useState("");
  const [editCategory, setEditCategory] = useState<string>(INDUSTRY_CATEGORIES[INDUSTRY_CATEGORIES.length - 1]);
  const [editTags, setEditTags] = useState("");
  const [textCategory, setTextCategory] = useState<string>("auto");
  const [pdfCategory, setPdfCategory] = useState<string>("auto");
  const [pdfAsBook, setPdfAsBook] = useState(true);
  const [showImport, setShowImport] = useState(false);
  const lastImportSignalRef = useRef(0);
  useEffect(() => {
    if (openImportSignal > 0 && openImportSignal !== lastImportSignalRef.current) {
      lastImportSignalRef.current = openImportSignal;
      setImportMode("url");
      setImportError(null);
      setShowImport(true);
    }
  }, [openImportSignal]);
  const lastCategoryNonceRef = useRef(0);
  useEffect(() => {
    if (initialCategoryFilter && initialCategoryFilter.nonce !== lastCategoryNonceRef.current) {
      lastCategoryNonceRef.current = initialCategoryFilter.nonce;
      setCategoryFilter(initialCategoryFilter.category);
      setFilter("all");
      setTagFilter(null);
    }
  }, [initialCategoryFilter]);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingFolder, setSyncingFolder] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState(() =>
    typeof window !== "undefined"
      ? window.localStorage.getItem("lexitrace.mdFolder") || ""
      : ""
  );

  const [importMode, setImportMode] = useState<"url" | "file" | "text">("url");
  const [textKind, setTextKind] = useState<"article" | "ai_note">("article");
  const [showClipperGuide, setShowClipperGuide] = useState(false);
  const [selectedHtmlFile, setSelectedHtmlFile] = useState<File | null>(null);
  const [fileDropDrag, setFileDropDrag] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!editingDoc && !showImport) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editingDoc) {
        setEditingDoc(null);
      } else if (showImport && !uploadStatus) {
        setShowImport(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingDoc, showImport, uploadStatus]);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [contentInput, setContentInput] = useState("");

  // PDF importer state
  const [pdfParsing, setPdfParsing] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);
  const manualPdf = useRef<File | undefined>(undefined);
  const [pdfBook, setPdfBook] = useState<ExtractedPdfBook | null>(null);
  const [pdfTitle, setPdfTitle] = useState("");
  const [pdfAuthor, setPdfAuthor] = useState("");
  const [pdfPublishedAt, setPdfPublishedAt] = useState("");
  const [pdfTags, setPdfTags] = useState("");
  const [pdfSplitMode, setPdfSplitMode] = useState<PdfSplitMode>("auto");
  const [pdfPagesPerChapter, setPdfPagesPerChapter] = useState(15);
  const [pdfPageRange, setPdfPageRange] = useState("");
  const [selectedChapterIds, setSelectedChapterIds] = useState<Record<string, boolean>>({});
  const [pdfImportMode, setPdfImportMode] = useState<"auto" | "manual">(() =>
    typeof window !== "undefined" && window.localStorage.getItem("lexitrace.pdfImportMode") === "manual" ? "manual" : "auto"
  );
  const [pdfAutoBusy, setPdfAutoBusy] = useState<{
    fileName: string;
    index: number;
    total: number;
    percent: number;
    stageLabel: string;
  } | null>(null);
  const autoCancelRef = useRef(false);
  const quickPdfInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedServerUrl, setCopiedServerUrl] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pdfParsedRange = useMemo(() => {
    if (!pdfBook) return null;
    return parsePageRanges(pdfPageRange, pdfBook.totalPages);
  }, [pdfBook, pdfPageRange]);

  const pdfChapters = useMemo(() => {
    if (!pdfBook) return [];
    return splitPdfPagesIntoChapters({
      bookTitle: pdfTitle || pdfBook.bookTitle,
      pageParagraphs: pdfBook.pageParagraphs,
      outline: pdfBook.outline,
      mode: pdfSplitMode,
      pagesPerChapter: pdfPagesPerChapter,
      richPages: pdfBook.richPages,
      imageUrls: pdfBook.imageUrls,
      chapterOnlyTitles: true,
      skipTrivialFrontMatter: true,
      pageRange: pdfPageRange,
    });
  }, [pdfBook, pdfTitle, pdfSplitMode, pdfPagesPerChapter, pdfPageRange]);

  const isChapterSelected = (id: string) => selectedChapterIds[id] !== false;

  const highlightCountByDoc = useMemo(() => {
    const m = new Map<string, { words: number; sentences: number }>();
    for (const h of highlights) {
      const cur = m.get(h.documentId) || { words: 0, sentences: 0 };
      if (h.type === "word") cur.words++;
      else cur.sentences++;
      m.set(h.documentId, cur);
    }
    return m;
  }, [highlights]);

  const learningVocabByDoc = useMemo(() => {
    const m = new Map<string, DocLearningVocabMatch>();
    if (vocabCards.length === 0) return m;
    for (const d of documents) {
      if (d.status === "done") continue;
      const res = findLearningVocabInDoc(d, vocabCards, 6);
      if (res.total > 0) m.set(d.id, res);
    }
    return m;
  }, [documents, vocabCards]);
  const reinforceDocCount = learningVocabByDoc.size;

  const categories = useMemo(() => new Map(documents.map(d => [d.id, getDocCategory(d)])), [documents]);
  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of categories.values()) {
      m.set(c, (m.get(c) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [categories]);

  const popularTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of documents) {
      for (const t of cleanTags(d.tags)) m.set(t, (m.get(t) || 0) + 1);
    }
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([t]) => t);
  }, [documents]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return documents
      .filter((d) => {
        const ct = getDocContentType(d);
        if (filter === "book" && ct !== "book") return false;
        if (filter === "article" && (d.kind !== "article" || ct === "book")) return false;
        if (filter === "ai_note" && d.kind !== "ai_note") return false;
        if (filter === "bookmarked" && !d.bookmarked) return false;
        if (format !== "all" && fileType(d).label !== format) return false;
        if (categoryFilter !== "all" && categories.get(d.id) !== categoryFilter) return false;
        if (tagFilter && !cleanTags(d.tags).includes(tagFilter)) return false;
        if (reinforceOnly && !learningVocabByDoc.has(d.id)) return false;
        if (!q) return true;
        return (
          d.title.toLowerCase().includes(q) ||
          (d.author || "").toLowerCase().includes(q) ||
          (d.summary || "").toLowerCase().includes(q) ||
          (d.sourceUrl || "").toLowerCase().includes(q) ||
          (d.meta?.htmlFileName || "").toLowerCase().includes(q) ||
          categories.get(d.id)?.toLowerCase().includes(q) ||
          cleanTags(d.tags).some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const direction = ascending ? 1 : -1;
        if (sortBy === "title") return direction * a.title.localeCompare(b.title, "zh-Hans-CN", { numeric: true });
        if (sortBy === "category") return direction * categories.get(a.id)!.localeCompare(categories.get(b.id)!, "zh-Hans-CN");
        if (sortBy === "progress") return direction * (progressValue(a, readingProgress[a.id]) - progressValue(b, readingProgress[b.id]));
        if (sortBy === "published") {
          const pa = a.meta?.publishedAt || "";
          const pb = b.meta?.publishedAt || "";
          if (!pa && !pb) return (b.createdAt || "").localeCompare(a.createdAt || "");
          if (!pa) return 1;
          if (!pb) return -1;
          const cmp = pa.localeCompare(pb);
          return cmp !== 0 ? direction * cmp : (b.createdAt || "").localeCompare(a.createdAt || "");
        }
        const key = sortBy === "updated" ? "updatedAt" : "createdAt";
        return direction * (a[key] || "").localeCompare(b[key] || "");
      });
  }, [documents, filter, query, categories, categoryFilter, tagFilter, reinforceOnly, learningVocabByDoc, sortBy, ascending, format, readingProgress]);

  const filterCounts = {
    all: documents.length,
    book: documents.filter((d) => getDocContentType(d) === "book").length,
    article: documents.filter((d) => d.kind === "article" && getDocContentType(d) !== "book").length,
    ai_note: documents.filter((d) => d.kind === "ai_note").length,
    bookmarked: documents.filter((d) => d.bookmarked).length,
  };

  const hasActiveFilters =
    filter !== "all" || format !== "all" || categoryFilter !== "all" || Boolean(tagFilter) || reinforceOnly || Boolean(query.trim());

  const clearAllFilters = () => {
    setFilter("all");
    setFormat("all");
    setCategoryFilter("all");
    setTagFilter(null);
    setReinforceOnly(false);
    setQuery("");
  };

  const openEditDialog = (doc: DocumentItem) => {
    setEditingDoc(doc);
    setEditTitle(doc.title);
    setEditAuthor(doc.author || "");
    setEditPublishedAt(doc.meta?.publishedAt || "");
    setEditCategory(getDocCategory(doc));
    setEditTags(cleanTags(doc.tags).join(", "));
  };

  const saveEditDialog = () => {
    if (!editingDoc) return;
    const nextMeta = { ...(editingDoc.meta || {}), category: editCategory };
    const normDate = normalizePublishedAt(editPublishedAt);
    if (normDate) nextMeta.publishedAt = normDate;
    else delete nextMeta.publishedAt;
    onUpdateDoc(editingDoc.id, {
      title: editTitle.trim() || editingDoc.title,
      author: editAuthor.trim() || undefined,
      tags: cleanTags(editTags),
      meta: nextMeta,
    });
    setEditingDoc(null);
  };

  const flashBanner = (msg: string) => {
    setSyncBanner(msg);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => setSyncBanner(null), 6000);
  };

  const existingDocMeta = () =>
    documents.map((d) => ({ id: d.id, title: d.title, subtitle: d.subtitle }));

  const handleSyncLocalFolder = async () => {
    if (syncingFolder) return;
    setSyncingFolder(true);
    setSyncBanner(null);
    try {
      try {
        window.localStorage.setItem("lexitrace.mdFolder", folderPath);
      } catch {
        // ignore storage error
      }
      const res = await fetch("/api/import-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath, existingDocuments: existingDocMeta() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "同步失败");
      onMergeImported({
        imported: Array.isArray(data.imported) ? data.imported : [],
        updated: Array.isArray(data.updated) ? data.updated : [],
      });
      flashBanner(
        `目录同步完成：新增 ${data.importedCount || 0} 篇，更新 ${data.updatedCount || 0} 篇（共扫描 ${
          data.totalFound || 0
        } 个文件）`
      );
    } catch (err) {
      setSyncBanner(err instanceof Error ? `同步失败：${err.message}` : "同步失败");
    } finally {
      setSyncingFolder(false);
    }
  };

  const importMarkdownFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setImportError(null);
    setSelectedHtmlFile(null);
    setPdfBook(null);
    setUploadStatus(files.length === 1 ? `正在导入 ${files[0].name}…` : `正在导入 ${files.length} 个 Markdown 文件…`);
    try {
      const allImported: DocumentItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (files.length > 1) {
          setUploadStatus(`正在导入 (${i + 1}/${files.length})：${file.name}…`);
        }
        const text = await file.text();
        const res = await fetch("/api/import-local", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, markdownContent: text }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `导入 ${file.name} 失败`);
        if (Array.isArray(data.imported)) allImported.push(...data.imported);
      }
      onMergeImported({ imported: allImported });
      setShowImport(false);
      flashBanner(allImported.length > 1 ? `已导入 ${allImported.length} 篇 Markdown` : "Markdown 导入成功");
      if (allImported[0]?.id) onOpenDoc(allImported[0].id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "上传解析失败");
    } finally {
      setUploadStatus(null);
    }
  };

  const handleUnifiedFiles = async (files: File[]) => {
    if (files.length === 0 || pdfParsing || uploadStatus) return;
    setImportError(null);
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    const htmls = files.filter((f) => /\.html?$/i.test(f.name) || f.type === "text/html");
    const mds = files.filter((f) => /\.(?:md|markdown|txt)$/i.test(f.name) || f.type === "text/markdown");

    if (pdfs.length > 0 && htmls.length === 0 && mds.length === 0) {
      setSelectedHtmlFile(null);
      if (pdfImportMode === "auto") {
        await autoImportPdfFiles(pdfs);
      } else {
        await handleSelectPdfManual(pdfs[0]);
      }
      return;
    }
    if (htmls.length > 0 && pdfs.length === 0 && mds.length === 0) {
      if (htmls.length > 1) {
        setImportError("请一次导入一个 HTML 文件。");
        return;
      }
      setPdfBook(null);
      setSelectedHtmlFile(htmls[0]);
      return;
    }
    if (mds.length > 0 && pdfs.length === 0 && htmls.length === 0) {
      await importMarkdownFiles(mds);
      return;
    }
    if (pdfs.length + htmls.length + mds.length > 0) {
      setImportError("请每次只选择同一种格式的文件（PDF、Markdown 或 HTML）。");
      return;
    }
    setImportError("暂仅支持 PDF (.pdf)、Markdown (.md) 与 HTML (.html/.htm) 文件。");
  };

  const handleUploadMarkdownFolder = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = "";
    if (fileList.length === 0) return;

    setImportError(null);
    setUploadStatus("正在读取文件夹…");

    try {
      const mdFiles: { file: File; relPath: string }[] = [];
      const imgFiles: { file: File; relPath: string }[] = [];

      for (const file of fileList) {
        const relPath = normalizeRelPath(
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
        );
        if (relPath.split("/").some((seg) => seg.startsWith("."))) continue;
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
          mdFiles.push({ file, relPath });
        } else if (IMAGE_EXT_RE.test(file.name) || file.type.startsWith("image/")) {
          imgFiles.push({ file, relPath });
        }
      }

      if (mdFiles.length === 0) {
        setImportError("所选文件夹中没有找到 .md 文件。");
        setUploadStatus(null);
        return;
      }

      // Compress & encode only referenced images once (cached by relative path).
      const compressedCache = new Map<string, Promise<string | null>>();
      const getCompressed = (img: { file: File; relPath: string }) => {
        const hit = compressedCache.get(img.relPath);
        if (hit) return hit;
        const p = fileToCompressedDataUrl(img.file, {
          maxBytes: 180 * 1024,
          maxDimension: 1400,
        })
          .then((r) => r.dataUrl)
          .catch(() => null);
        compressedCache.set(img.relPath, p);
        return p;
      };

      const bundle: {
        docId: string;
        filename: string;
        relativePath: string;
        markdownContent: string;
        imageMap: Record<string, string>;
      }[] = [];

      for (let idx = 0; idx < mdFiles.length; idx++) {
        const item = mdFiles[idx];
        setUploadStatus(`正在处理文件 (${idx + 1}/${mdFiles.length})：${item.file.name}`);
        const content = await item.file.text();
        const refs = extractImageRefsFromMarkdown(content).slice(0, 20);
        const mdDir = dirnamePosix(item.relPath);
        const imageMap: Record<string, string> = {};
        const usedImages = new Set<string>();
        let embeddedCount = 0;

        for (const ref of refs) {
          if (embeddedCount >= 10) break;
          if (/^https?:\/\//i.test(ref) || ref.startsWith("data:image/")) continue;
          const cleanRef = safeDecode(ref.split(/[?#]/)[0]);
          const targetRel = normalizeRelPath(joinPosix(mdDir, cleanRef));
          const targetBase = basenamePosix(cleanRef).toLowerCase();

          const hit =
            imgFiles.find((img) => img.relPath.toLowerCase() === targetRel.toLowerCase()) ||
            imgFiles.find((img) =>
              img.relPath.toLowerCase().endsWith(`/${normalizeRelPath(cleanRef).toLowerCase()}`)
            ) ||
            imgFiles.find((img) => basenamePosix(img.relPath).toLowerCase() === targetBase);

          if (hit && !usedImages.has(hit.relPath)) {
            const dataUrl = await getCompressed(hit);
            if (dataUrl) {
              imageMap[hit.relPath] = dataUrl;
              usedImages.add(hit.relPath);
              embeddedCount++;
            }
          }
        }

        bundle.push({
          docId: `doc-md-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          filename: item.file.name,
          relativePath: item.relPath,
          markdownContent: content,
          imageMap,
        });
      }

      // Split into body-size-safe batches (Vercel request body cap is ~4.5MB).
      const batches: (typeof bundle)[] = [];
      let currentBatch: typeof bundle = [];
      let currentChars = 0;
      for (const b of bundle) {
        const len = JSON.stringify(b).length;
        if (currentBatch.length > 0 && currentChars + len > MAX_BUNDLE_CHARS) {
          batches.push(currentBatch);
          currentBatch = [];
          currentChars = 0;
        }
        currentBatch.push(b);
        currentChars += len;
      }
      if (currentBatch.length > 0) batches.push(currentBatch);

      const allImported: DocumentItem[] = [];
      for (let bi = 0; bi < batches.length; bi++) {
        setUploadStatus(
          batches.length > 1
            ? `正在导入第 ${bi + 1}/${batches.length} 批（共 ${bundle.length} 篇）…`
            : `正在导入 ${bundle.length} 篇文档…`
        );
        const res = await fetch("/api/import-local", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bundle: batches[bi] }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "导入文件夹失败");
        if (Array.isArray(data.imported)) allImported.push(...data.imported);
      }

      onMergeImported({ imported: allImported });
      setShowImport(false);
      flashBanner(`已导入 ${allImported.length} 篇 Markdown`);
      if (allImported[0]?.id) onOpenDoc(allImported[0].id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "上传文件夹失败");
    } finally {
      setUploadStatus(null);
    }
  };

  const switchPdfImportMode = (mode: "auto" | "manual") => {
    setPdfImportMode(mode);
    try { window.localStorage.setItem("lexitrace.pdfImportMode", mode); } catch { /* ignore */ }
  };

  const handleSelectPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    if (pdfImportMode === "auto") {
      await autoImportPdfFiles(files);
    } else {
      setImportMode("file");
      setSelectedHtmlFile(null);
      setShowImport(true);
      await handleSelectPdfManual(files[0]);
    }
  };

  const handleSelectPdfManual = async (file: File) => {
    setImportError(null);
    setPdfBook(null);
    setPdfParsing(true);
    setPdfProgress({ done: 0, total: 1 });
    setSelectedChapterIds({});

    try {
      const extracted = await extractPdfInBrowser(file, (done, total) => {
        setPdfProgress({ done, total });
      });
      manualPdf.current = file;
      setPdfBook(extracted);
      const stem = file.name.replace(/\.pdf$/i, "").trim();
      const cleanTitle = stem.length >= 2 && !/^[\d_-]{4,}$/.test(stem) ? stem : extracted.bookTitle;
      setPdfTitle(cleanTitle);
      setPdfAuthor(extracted.author || "");
      setPdfPublishedAt(extracted.publishedAt || "");
      setPdfTags(inferAutoTags(cleanTitle, extracted.pageParagraphs.slice(0, 3).flat().slice(0, 30).join(" ")).join(", "));
      setPdfCategory("auto");
      setPdfSplitMode("auto");
      setPdfPageRange("");
      setPdfAsBook(true);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? `PDF 解析失败：${err.message}`
          : "PDF 解析失败，请确认文件未加密且包含文字层"
      );
    } finally {
      setPdfParsing(false);
      setPdfProgress(null);
    }
  };

  // Fully automatic local PDF pipeline (zero AI / zero token cost):
  // parse layout -> restore bold/italic, tables, lists, callouts & H2/H3 hierarchy -> chapter merge into ONE book
  // -> auto category + tags -> upload illustrations to cloud asset storage -> add to library & open.
  const autoImportPdfFiles = async (files: File[]) => {
    const pdfFiles = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (pdfFiles.length === 0 || pdfParsing) return;

    setImportError(null);
    setPdfBook(null);
    setPdfParsing(true);
    setShowImport(false); // close modal immediately; progress lives in a lightweight top banner
    autoCancelRef.current = false;

    const known = [...documents].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    let importedCount = 0;
    let firstInfo = "";
    let firstOpenedId = "";
    let totalCloudImages = 0;
    let lastError = "";

    for (let fi = 0; fi < pdfFiles.length; fi++) {
      if (autoCancelRef.current) break;
      const file = pdfFiles[fi];
      const stem = file.name.replace(/\.pdf$/i, "").trim();
      const fallbackLabel = stem || file.name;
      const bookId = `doc-book-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let cloudImages = 0;

      setPdfAutoBusy({
        fileName: fallbackLabel,
        index: fi + 1,
        total: pdfFiles.length,
        percent: 2,
        stageLabel: "解析文字层与字体样式…",
      });

      try {
        const pdfHash = await pdfFingerprint(await file.arrayBuffer());
        const previous = known.find(d => d.meta?.pdfHash === pdfHash);
        const legacy = known.find(d => !d.meta?.pdfHash && d.id.startsWith("doc-book-") && d.title === stem);
        const skipLegacyDuplicate =
          legacy &&
          !(await confirm({
            title: "文库已有同名旧书",
            message: "若是不同版本，点击「另行导入」；否则将直接打开已有书籍。",
            confirmLabel: "另行导入",
            cancelLabel: "打开已有书籍",
            destructive: false,
          }));
        if (previous || skipLegacyDuplicate) {
          if (previous && !await onImportPdf([previous], file)) break;
          firstOpenedId ||= (previous || legacy)!.id;
          continue;
        }
        const extracted = await extractPdfInBrowser(
          file,
          (done, total) => {
            const ratio = total > 0 ? done / total : 0;
            setPdfAutoBusy((prev) =>
              prev
                ? {
                    ...prev,
                    percent: Math.max(prev.percent, Math.min(88, Math.round(ratio * 88))),
                    stageLabel: ratio < 0.75 ? "解析排版、粗斜体与表格…" : "绘制插画并上传云端…",
                  }
                : prev
            );
          },
          {
            uploadIllustration: async (blob, key, pageNum) => {
              try {
                const ext = blob.type === "image/jpeg" ? ".jpg" : ".webp";
                const fd = new FormData();
                const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, "_");
                fd.append("file", new File([blob], `p${pageNum}-${safeKey}${ext}`, { type: blob.type || "image/webp" }));
                fd.append("persist", "true");
                fd.append("docId", bookId);
                const res = await fetch("/api/assets/upload", { method: "POST", body: fd });
                if (!res.ok) return null;
                const data = await res.json();
                if (data && typeof data.url === "string" && data.url.startsWith("/api/assets/")) {
                  cloudImages++;
                  return data.url as string;
                }
                return null;
              } catch {
                return null;
              }
            },
          }
        );

        if (autoCancelRef.current) break;

        const cleanTitle = stem.length >= 2 && !/^[\d_-]{4,}$/.test(stem) ? stem : extracted.bookTitle;
        const chapters = splitPdfPagesIntoChapters({
          bookTitle: cleanTitle,
          pageParagraphs: extracted.pageParagraphs,
          outline: extracted.outline,
          mode: "auto",
          richPages: extracted.richPages,
          imageUrls: extracted.imageUrls,
          chapterOnlyTitles: true,
          skipTrivialFrontMatter: true,
        }).filter((ch) => ch.paragraphs.some((p) => p.trim().length > 2));

        if (chapters.length === 0 || extracted.likelyScanned) {
          throw new Error(
            extracted.likelyScanned
              ? "未检测到可选中的文字层（疑似纯扫描件），建议先 OCR 转成文字版后再导入"
              : "未能识别出有效正文段落"
          );
        }

        setPdfAutoBusy((prev) =>
          prev ? { ...prev, percent: 94, stageLabel: "保存正文和 PDF 原件…" } : prev
        );
        const bodySample = chapters
          .flatMap((ch) => ch.paragraphs)
          .filter((p) => !p.startsWith("[图片]"))
          .slice(0, 80)
          .join(" ");
        const autoTags = inferAutoTags(cleanTitle, bodySample);
        const book = buildBookFromChapterDrafts({
          bookTitle: cleanTitle,
          author: extracted.author,
          publishedAt: extracted.publishedAt,
          tags: autoTags,
          category: "auto",
          chapters,
          id: bookId,
          nowIso: new Date().toISOString(),
        });

        book.meta = { ...book.meta, pdfHash, paragraphCount: book.paragraphs.length,
          wordCount: countEnglishWordsInParagraphs(book.paragraphs) };
        known.unshift(book);
        if (!await onImportPdf([book], file)) throw new Error("保存未确认，请在文库重试保存，暂勿重复导入");
        importedCount++;
        totalCloudImages += cloudImages;
        if (!firstOpenedId) {
          firstOpenedId = book.id;
          firstInfo = `${chapters.length} 章 · ${book.meta?.category || "其他"}`;
        }
        setPdfAutoBusy((prev) => (prev ? { ...prev, percent: 100 } : prev));
      } catch (err) {
        lastError = `《${fallbackLabel}》${err instanceof Error ? err.message : "解析失败"}`;
      }
    }

    setPdfParsing(false);
    setPdfAutoBusy(null);

    if (lastError) {
      setImportError(`自动导入未完成：${lastError}`);
    }
    if (!importedCount && firstOpenedId && !lastError) {
      flashBanner("文库已有这本书，已跳过重复导入");
      onOpenDoc(firstOpenedId);
    }
    if (importedCount > 0 && !lastError) {
      const cloudNote = totalCloudImages > 0 ? ` · ${totalCloudImages} 张插画已存云端` : "";
      const msg =
        importedCount === 1
          ? `已导入《${pdfFiles[0].name.replace(/\.pdf$/i, "")}》（${firstInfo}${cloudNote}），正在打开`
          : `已自动导入 ${importedCount} 本书${cloudNote}，已为你打开第 1 本`;
      flashBanner(msg);
      if (firstOpenedId) onOpenDoc(firstOpenedId);
    }
  };

  const saveSelectedPdf = async (docs: DocumentItem[]) => {
    setPdfParsing(true);
    const saved = await onImportPdf(docs, manualPdf.current);
    manualPdf.current = undefined;
    setPdfParsing(false);
    if (!saved) {
      setShowImport(false);
      setPdfBook(null);
      setImportError("保存未确认，请在文库重试保存，暂勿重复导入");
    }
    return saved;
  };

  const handleImportPdfChapters = async () => {
    const chosen = pdfChapters.filter((ch) => isChapterSelected(ch.id));
    if (chosen.length === 0) {
      setImportError("请至少选择一个章节");
      return;
    }
    if (!pdfBook) return;

    const nowBase = Date.now();
    const tags = cleanTags(pdfTags);
    const bookLabel = pdfTitle.trim() || pdfBook.bookTitle;

    // Default: combine selected chapters into ONE book with in-reader chapter navigation.
    if (pdfAsBook || chosen.length === 1) {
      const book = buildBookFromChapterDrafts({
        bookTitle: bookLabel,
        author: pdfAuthor,
        publishedAt: pdfPublishedAt,
        tags,
        category: pdfCategory,
        chapters: chosen,
        id: `doc-book-${nowBase}-${Math.random().toString(36).slice(2, 6)}`,
        nowIso: new Date(nowBase).toISOString(),
      });
      if (manualPdf.current && chosen.length === pdfChapters.length) {
        const pdfHash = await pdfFingerprint(await manualPdf.current.arrayBuffer());
        const previous = documents.find(d => d.meta?.pdfHash === pdfHash);
        if (previous) {
          if (!await onImportPdf([previous], manualPdf.current)) return;
          setShowImport(false);
          setPdfBook(null);
          manualPdf.current = undefined;
          onOpenDoc(previous.id);
          return;
        }
        book.meta = { ...book.meta, pdfHash, paragraphCount: book.paragraphs.length,
          wordCount: countEnglishWordsInParagraphs(book.paragraphs) };
      }
      if (!await saveSelectedPdf([book])) return;
      setShowImport(false);
      setPdfBook(null);
      setImportError(null);
      flashBanner(`已导入《${book.title}》（共 ${chosen.length} 章，阅读页内点「目录」跳转）`);
      onOpenDoc(book.id);
      return;
    }

    // Opt-in: import as separate articles when user explicitly unchecks "merge as one book".
    const normPdfDate = normalizePublishedAt(pdfPublishedAt);
    const newDocs: DocumentItem[] = chosen.map((ch, i) => {
      const now = new Date(nowBase + i).toISOString();
      const category =
        pdfCategory !== "auto"
          ? pdfCategory
          : inferDocumentCategory(ch.title, ch.paragraphs.slice(0, 20).join(" "), "其他");
      return {
        id: `doc-pdf-${nowBase}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        title: ch.title,
        subtitle: `${ch.startPage}–${ch.endPage} 页`,
        author: pdfAuthor.trim() || undefined,
        kind: "article",
        status: "unread",
        bookmarked: false,
        tags,
        paragraphs: ch.paragraphs,
        meta: {
          contentType: "article",
          category,
          ...(normPdfDate ? { publishedAt: normPdfDate } : {}),
          pdfPages: ch.paragraphs.map((_, n) => ch.paragraphExtras?.[n]?.pdfPage ?? ch.startPage),
        },
        createdAt: now,
        updatedAt: now,
      };
    });

    if (!await saveSelectedPdf(newDocs)) return;

    setShowImport(false);
    setPdfBook(null);
    setImportError(null);
    flashBanner(`已导入 ${newDocs.length} 篇文章`);
    if (newDocs[0]) onOpenDoc(newDocs[0].id);
  };

  const openImport = (mode: typeof importMode) => {
    setImportMode(mode);
    setImportError(null);
    setSelectedHtmlFile(null);
    setShowImport(true);
  };

  const removeDocs = async (docs: DocumentItem[]) => {
    // The sync API accepts at most 1,000 document tombstones in one request.
    if (docs.length > 1000) {
      flashBanner("每次最多删除 1,000 份文档，请分批选择。");
      return false;
    }
    const ok = await confirm({
      title: docs.length === 1 ? "删除这份文档？" : `删除选中的 ${docs.length} 份文档？`,
      message: (docs.length === 1 ? `《${docs[0].title}》的` : "所选文档的") +
        "划线、笔记、对话与阅读记录会一并移除，已加入单词本的单词卡会保留。",
      confirmLabel: "确认删除",
    });
    if (ok) onDeleteDocs(docs.map(d => d.id));
    return ok;
  };

  const handleCreateDoc = () => {
    const paragraphs = contentInput
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (!title.trim() || paragraphs.length === 0) {
      setImportError("请填写标题和正文");
      return;
    }

    const now = new Date().toISOString();
    const cleanTitle = title.trim();
    const category =
      textCategory !== "auto"
        ? textCategory
        : inferDocumentCategory(cleanTitle, paragraphs.slice(0, 30).join(" "), "其他");
    const newDoc: DocumentItem = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: cleanTitle,
      author: author.trim() || undefined,
      kind: textKind,
      status: "unread",
      bookmarked: false,
      tags: cleanTags(tagsInput),
      paragraphs,
      meta: { contentType: "article", category },
      createdAt: now,
      updatedAt: now,
    };

    onAddDoc(newDoc);
    setShowImport(false);
    setTitle("");
    setAuthor("");
    setTagsInput("");
    setTextCategory("auto");
    setContentInput("");
    setImportError(null);
    onOpenDoc(newDoc.id);
  };

  const currentOrigin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F5F7] px-4 sm:px-8 py-6 sm:py-9 h-full">
      <div className="max-w-[1200px] mx-auto">
        {/* Hidden file inputs */}
        <input
          ref={(el) => {
            folderInputRef.current = el;
            if (el) {
              el.setAttribute("webkitdirectory", "");
              el.setAttribute("directory", "");
            }
          }}
          type="file"
          multiple
          onChange={handleUploadMarkdownFolder}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight">文库</h1>
            <span className="text-[13px] text-[#6e6e73]">{hasActiveFilters ? `${filtered.length} / ` : ""}{documents.length} 项</span>
            {onRefreshCloud && (
              <button title="同步云端文库" aria-label="同步云端文库" disabled={refreshing}
                className="apple-icon-btn self-center" onClick={async () => {
                  setRefreshing(true);
                  try { await onRefreshCloud(); } finally { setRefreshing(false); }
                }}>
                <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
              </button>
            )}
          </div>
          <div className="flex items-center flex-wrap gap-1.5 sm:gap-2 [&>button]:!px-2 sm:[&>button]:!px-3 [&>button]:!text-xs sm:[&>button]:!text-[12.5px]">
            <button onClick={() => openImport("url")} className="apple-btn">
              <Globe size={15} /> 导入网页
            </button>
            <button
              type="button"
              onClick={() => quickPdfInputRef.current?.click()}
              disabled={pdfParsing}
              className="apple-btn !text-[12.5px]"
              title={
                pdfImportMode === "auto"
                  ? "支持多选和自动分章。登录后原 PDF 会同步到个人云端，访客仅存本机。"
                  : "手动确认章节与标签。登录后原 PDF 会同步到个人云端，访客仅存本机。"
              }
            >
              {pdfParsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
              导入 PDF
            </button>
            <input
              ref={quickPdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={handleSelectPdfFile}
            />
            <button onClick={() => openImport("file")} className="apple-btn-primary">
              <Plus className="w-4 h-4" /> <span>导入<span className="hidden sm:inline">内容</span></span>
            </button>
          </div>
        </div>

        {syncingFolder && <p role="status" className="mb-4 text-sm text-[#6e6e73]">正在同步本机 Markdown 目录…</p>}
        {pdfAutoBusy && (
          <div className="mb-4 rounded-2xl bg-white border border-black/[0.06] px-4 py-3 text-[12.5px]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] shrink-0" />
                <span className="truncate font-medium text-[#1d1d1f]">
                  {pdfAutoBusy.total > 1 ? `(${pdfAutoBusy.index}/${pdfAutoBusy.total}) ` : ""}
                  {pdfAutoBusy.fileName}
                </span>
                <span className="text-[#6e6e73] shrink-0 hidden sm:inline">· {pdfAutoBusy.stageLabel}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[#6e6e73] tabular-nums">{Math.min(100, Math.max(0, pdfAutoBusy.percent))}%</span>
                {pdfAutoBusy.total > 1 && (
                  <button
                    type="button"
                    onClick={() => { autoCancelRef.current = true; }}
                    className="text-[12px] text-[#6e6e73] hover:text-[#1d1d1f]"
                  >
                    取消剩余
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 h-1 rounded-full bg-black/[0.06] overflow-hidden">
              <div
                className="h-full bg-[#0071E3] transition-all duration-200"
                style={{ width: `${Math.max(3, Math.min(100, pdfAutoBusy.percent))}%` }}
              />
            </div>
          </div>
        )}

        {uploadStatus && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-white border border-black/[0.06] text-[#3a3a3e] text-[12.5px] flex items-center gap-2.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3] shrink-0" />
            <span>{uploadStatus}</span>
          </div>
        )}

        {importError && !showImport && (
          <div role="alert" className="mb-4 apple-alert-error !rounded-2xl !px-4 !py-2.5 text-[12.5px] flex items-center justify-between gap-2">
            <span>{importError}</span>
            <button onClick={() => setImportError(null)} className="apple-icon-btn !w-6 !h-6" aria-label="关闭错误提示">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {syncBanner && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-white border border-black/[0.06] text-[#1d1d1f] text-[12.5px] flex items-center justify-between gap-2">
            <span>{syncBanner}</span>
            <button onClick={() => setSyncBanner(null)} className="apple-icon-btn !w-6 !h-6">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="mb-4 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-black/[0.09]">
            <nav className="flex gap-3 sm:gap-7 overflow-x-auto" aria-label="文库分组">
              {([["all", "全部"], ["book", "书籍"], ["article", "文章"], ["ai_note", "笔记"], ["bookmarked", "收藏"]] as const).map(([k, label]) => (
                <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}
                  className={`text-[13px] pb-3 pt-1 font-medium border-b-2 whitespace-nowrap ${filter === k ? "text-[#0071e3] border-[#0071e3]" : "text-[#6e6e73] border-transparent hover:text-[#1d1d1f]"}`}>
                  {label}<span className="hidden sm:inline ml-1.5 text-[11px] tabular-nums opacity-80">{filterCounts[k]}</span>
                </button>
              ))}
            </nav>
            <div className="apple-segmented mb-2 shrink-0">
              <button title="列表视图" aria-pressed={view === "list"} data-active={view === "list"} onClick={() => changeView("list")} className="!px-2 !py-1.5"><List size={16} /></button>
              <button title="卡片视图" aria-pressed={view === "grid"} data-active={view === "grid"} onClick={() => changeView("grid")} className="!px-2 !py-1.5"><LayoutGrid size={16} /></button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[210px] mr-auto">
              <Search className="w-4 h-4 text-[#86868b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input type="search" aria-label="搜索文库" value={query} onChange={e => setQuery(e.target.value)}
                placeholder="搜索名称、作者、网址或标签…" className="apple-input !h-9 !py-0 !pl-9 !pr-8" />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.06] transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 [&>select]:!h-9 [&>select]:!py-0 [&>select]:!rounded-[10px] max-sm:[&>select]:!pl-2.5">
              <select aria-label="来源筛选" value={format} onChange={e => setFormat(e.target.value)} className="apple-input !w-auto !text-[12px]">
                <option value="all">全部来源</option>
                <option>网页</option><option>HTML</option>
              </select>
              <select
                aria-label="行业分类筛选"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="apple-input !w-auto !text-[12px]"
              >
                <option value="all">全部分类</option>
                {categoryCounts.map(([cat, n]) => (
                  <option key={cat} value={cat}>
                    {cat} ({n})
                  </option>
                ))}
              </select>

              <select
                aria-label="排序方式"
                value={sortBy}
                onChange={e => sortByField(e.target.value as LibrarySort)}
                className="apple-input !w-auto !text-[12px]"
              >
                <option value="imported">导入时间</option>
                <option value="published">发布日期</option>
                <option value="updated">更新时间</option>
                <option value="title">名称</option>
                <option value="progress">阅读进度</option>
                <option value="category">分类</option>
              </select>
              <button className="apple-icon-btn bg-white border border-black/[0.12] hover:!border-black/[0.22] !rounded-[10px] !w-9 !h-9 shrink-0" onClick={() => setAscending(!ascending)}
                title={ascending ? "升序，点击降序排列" : "降序，点击升序排列"}>
                {ascending ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
              </button>
            </div>
          </div>

          {(popularTags.length > 0 || reinforceDocCount > 0 || hasActiveFilters) && (
            <div className="flex sm:flex-wrap items-center gap-1.5 text-[11.5px] max-sm:overflow-x-auto [&>button]:shrink-0">
              {reinforceDocCount > 0 && (
                <button
                  type="button"
                  aria-pressed={reinforceOnly}
                  onClick={() => setReinforceOnly((v) => !v)}
                  title="筛选未读完且包含你在学生词的文章，边读边复现记忆"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-colors whitespace-nowrap font-medium ${
                    reinforceOnly
                      ? "bg-[#0071E3] text-white"
                      : "bg-white text-[#1d1d1f] border border-black/[0.08] hover:border-[#0071E3]/40 hover:text-[#0071E3]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full ${reinforceOnly ? "bg-white" : "bg-[#0071E3]"}`}
                  />
                  以读代背 · 含在学生词 ({reinforceDocCount})
                </button>
              )}
              {popularTags.length > 0 && <span className="text-[#86868b] mr-1 shrink-0">标签</span>}
              {popularTags.map((tag) => {
                const active = tagFilter === tag;
                return (
                  <button
                    key={tag}
                    onClick={() => setTagFilter(active ? null : tag)}
                    className={`px-2.5 py-1 rounded-full transition-colors whitespace-nowrap ${
                      active
                        ? "bg-[#0071E3] text-white font-medium"
                        : "bg-white text-[#5e5e63] border border-black/[0.07] hover:border-[#0071E3]/40 hover:text-[#0071E3]"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
              {hasActiveFilters && (
                <button
                  onClick={clearAllFilters}
                  className="ml-auto text-[#0071E3] hover:underline px-1 py-1 max-sm:order-first max-sm:ml-0"
                >
                  清除筛选
                </button>
              )}
            </div>
          )}
        </div>

        {view === "list" && filtered.length > 0 && (
          <LibraryList key={JSON.stringify([filter, format, tagFilter, categoryFilter, reinforceOnly, query])}
            docs={filtered} progress={readingProgress} marks={highlightCountByDoc} learningVocab={learningVocabByDoc} categories={categories}
            sort={sortBy} ascending={ascending} onSort={sortByField}
            onRead={onOpenDoc} onEdit={openEditDialog} onBookmark={onToggleBookmark}
            onRemove={removeDocs} onBookmarkMany={onBookmarkDocs} />
        )}
        {view === "grid" && <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((doc) => {
            const hlCounts = highlightCountByDoc.get(doc.id) || { words: 0, sentences: 0 };
            const lv = learningVocabByDoc.get(doc.id);
            const prog = readingProgress[doc.id];
            const isBook = getDocContentType(doc) === "book";
            const category = categories.get(doc.id);
            const tags = cleanTags(doc.tags);
            const subtitleText = getCleanCardSubtitle(doc);
            const chapterCount =
              doc.meta?.chapters?.filter((c) => (c.level ?? 1) === 1).length || 0;
            const publishedLabel = formatPublishedAt(doc.meta?.publishedAt);
            const importLabel = formatImportTime(doc.createdAt);
            const statusText =
              doc.status === "done" || (prog && prog.progressPercent >= 98)
                ? "已读完"
                : doc.status === "reading" || (prog && prog.progressPercent > 0)
                ? prog && prog.progressPercent > 0
                  ? `阅读中 ${prog.progressPercent}%`
                  : "阅读中"
                : "未读";

            return (
              <article
                key={doc.id}
                onClick={() => onOpenDoc(doc.id)}
                className="apple-surface p-5 sm:p-5 flex flex-col justify-between gap-3.5 group transition-all cursor-pointer hover:shadow-[0_6px_24px_rgba(0,0,0,0.05)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-1.5 text-[11.5px] text-[#86868b]">
                      {isBook ? (
                        <BookOpen className="w-3.5 h-3.5 text-[#0071E3]" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-[#a1a1a6]" />
                      )}
                      <span className={isBook ? "text-[#3a3a3c] font-medium" : ""}>
                        {fileType(doc).label}
                      </span>
                      <span className="text-[#d2d2d7]">·</span>
                      <span>{statusText}</span>
                    </div>
                    <div
                      className="flex items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => openEditDialog(doc)}
                        className="apple-icon-btn !w-7 !h-7"
                        title="编辑标签、分类与信息"
                        aria-label="编辑标签与分类"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#6e6e73]" />
                      </button>
                      <button
                        onClick={() => onToggleBookmark(doc.id)}
                        className="apple-icon-btn !w-7 !h-7"
                        title={doc.bookmarked ? "取消收藏" : "收藏"}
                        aria-label="收藏文章"
                      >
                        <Bookmark
                          className={`w-4 h-4 ${
                            doc.bookmarked ? "text-[#0071E3]" : "text-[#c7c7cc]"
                          }`}
                          fill={doc.bookmarked ? "currentColor" : "none"}
                        />
                      </button>
                      <button
                        onClick={() => void removeDocs([doc])}
                        className="apple-icon-btn !w-7 !h-7 opacity-60 hover:opacity-100 hover:!text-[#D70015] active:scale-[0.95]"
                        title="删除"
                        aria-label="删除文章"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <h3
                    className={`${
                      isBook ? "font-serif-reading text-[19px]" : "font-serif-reading text-[17px]"
                    } font-semibold text-[#1d1d1f] leading-[1.38] line-clamp-2 group-hover:text-[#0071E3] transition-colors`}
                  >
                    {doc.title}
                  </h3>
                  {subtitleText && (
                    <p className="text-[12px] text-[#86868b] mt-1.5 line-clamp-1">{subtitleText}</p>
                  )}
                  {doc.summary && (
                    <p className="text-[12.5px] text-[#6e6e73] mt-2 line-clamp-2 leading-relaxed">
                      {doc.summary}
                    </p>
                  )}

                  {prog && prog.progressPercent > 0 && statusText !== "已读完" && (
                    <div className="mt-3.5 h-1 bg-black/[0.05] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0071E3] rounded-full transition-all"
                        style={{ width: `${Math.max(3, prog.progressPercent)}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-black/[0.05] space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#f5f5f7] text-[#3a3a3c] font-medium">
                      {category}
                    </span>
                    <div className="flex items-center gap-2 text-[#86868b] truncate">
                      {publishedLabel && (
                        <span title={`原始发布日期：${publishedLabel}`}>
                          发布 {publishedLabel}
                        </span>
                      )}
                      {publishedLabel && importLabel && <span className="text-[#d2d2d7]">·</span>}
                      {importLabel && (
                        <span
                          title={`导入时间：${new Date(doc.createdAt).toLocaleString("zh-CN")}`}
                        >
                          导入于 {importLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-[11.5px] text-[#86868b] mr-0.5 whitespace-nowrap">
                        {isBook
                          ? chapterCount > 0
                            ? `共 ${chapterCount} 章`
                            : doc.bodyDeferred && !doc.meta?.paragraphCount ? "按需加载" : `共 ${doc.meta?.paragraphCount ?? doc.paragraphs.length} 段`
                          : `${doc.paragraphs.length} 段`}
                        {hlCounts.words > 0 ? ` · ${hlCounts.words} 生词` : ""}
                      </span>
                      {lv && lv.total > 0 && (
                        <span
                          title={`以读代背 · 含在学生词：${lv.words.join(", ")}`}
                          className="px-2 py-0.5 rounded-full bg-[#0071E3]/[0.08] text-[#0071E3] font-medium text-[11px] whitespace-nowrap"
                        >
                          含 {lv.total} 个在学生词
                        </span>
                      )}
                      {tags.slice(0, 3).map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full bg-[#f5f5f7] text-[#5e5e63] text-[11px] whitespace-nowrap"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                      {doc.sourceUrl && /^https?:\/\//i.test(doc.sourceUrl) && (
                        <a
                          href={doc.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="打开原始网页"
                          onClick={(e) => e.stopPropagation()}
                          className="apple-icon-btn !w-6 !h-6"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <span className="inline-flex items-center gap-0.5 text-[12px] font-medium text-[#0071E3]">
                        阅读
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>}

        {filtered.length === 0 && (
          <div role="status" aria-live="polite" className="apple-surface p-14 text-center space-y-3">
            <BookOpen className="w-7 h-7 text-[#c7c7cc] mx-auto" aria-hidden="true" />
            <p className="text-[14px] text-[#6e6e73]">
              {documents.length === 0
                ? "文库还是空的"
                : query.trim()
                ? `没有找到与「${query.trim()}」匹配的文章`
                : "当前筛选条件下没有匹配的内容"}
            </p>
            {documents.length === 0 ? (
              <button
                type="button"
                onClick={() => openImport("url")}
                className="apple-btn-primary mt-1"
              >
                导入第一篇文章
              </button>
            ) : (
              <button
                type="button"
                onClick={clearAllFilters}
                className="apple-btn mt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
              >
                清空筛选条件
              </button>
            )}
          </div>
        )}
      </div>

      {/* Import Modal */}
      {showImport && (
        <div
          className="fixed inset-0 z-50 apple-modal-backdrop flex items-center justify-center p-3 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !uploadStatus) setShowImport(false);
          }}
        >
          <div role="dialog" aria-label="导入内容" aria-modal="true" className="apple-modal w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 pt-5 pb-3 flex items-center justify-between shrink-0">
              <h2 className="text-[17px] font-semibold text-[#1d1d1f]">导入内容</h2>
              <button
                onClick={() => setShowImport(false)}
                className="apple-icon-btn"
                aria-label="关闭导入窗口"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pb-5 space-y-4 overflow-y-auto flex-1 text-[13px]">
              <div className="apple-segmented w-full flex">
                {(
                  [
                    ["url", "网页"],
                    ["file", "文件"],
                    ["text", "文本"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    className="flex-1 !px-3"
                    data-active={importMode === m}
                    onClick={() => {
                      setImportMode(m);
                      setImportError(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {importMode === "url" && (
                <div className="space-y-4">
                  <WebImport
                    mode="url"
                    onSave={(doc) => {
                      onAddDoc(doc);
                      setShowImport(false);
                      onOpenDoc(doc.id);
                    }}
                  />

                  <div className="pt-2 border-t border-black/[0.06]">
                    <button
                      type="button"
                      onClick={() => setShowClipperGuide((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-[12px] text-[#6e6e73] hover:text-[#1d1d1f] transition-colors py-1"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Puzzle className="w-3.5 h-3.5 text-[#0071E3]" />
                        需要登录或动态加载的网页？使用浏览器剪藏插件
                      </span>
                      {showClipperGuide ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                      )}
                    </button>

                    {showClipperGuide && (
                      <div className="mt-2.5 space-y-2.5 text-[12px] text-[#3a3a3e] leading-relaxed">
                        <div className="p-3.5 rounded-xl bg-[#F5F5F7] space-y-1.5">
                          <div className="font-medium text-[#1d1d1f]">安装到 Chrome（开发者模式）</div>
                          <ol className="list-decimal list-inside space-y-1 text-[#5e5e63]">
                            <li>
                              打开 <code className="px-1.5 py-0.5 rounded bg-white">chrome://extensions</code>，开启「开发者模式」
                            </li>
                            <li>
                              点击「加载已解压的扩展程序」，选择项目内的 <code className="px-1.5 py-0.5 rounded bg-white">chrome-extension</code> 文件夹
                            </li>
                            <li>在插件弹窗中填入下方服务地址并登录账号即可一键剪藏</li>
                          </ol>
                        </div>

                        <div className="flex items-center gap-2">
                          <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] font-mono text-[11.5px] text-[#1d1d1f] truncate">
                            {currentOrigin}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(currentOrigin);
                              setCopiedServerUrl(true);
                              setTimeout(() => setCopiedServerUrl(false), 2000);
                            }}
                            className="apple-btn !py-1.5 !px-3 !text-[11.5px]"
                          >
                            {copiedServerUrl && <Check className="w-3 h-3" />}
                            {copiedServerUrl ? "已复制" : "复制地址"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {uploadStatus && (
                <div className="p-3 rounded-xl bg-[#0071E3]/[0.06] text-[#0071E3] text-[12.5px] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{uploadStatus}</span>
                </div>
              )}

              {importMode === "file" && (
                <div className="space-y-3.5">
                  {selectedHtmlFile ? (
                    <WebImport
                      key={`${selectedHtmlFile.name}-${selectedHtmlFile.lastModified}`}
                      mode="html"
                      initialFile={selectedHtmlFile}
                      onResetFile={() => setSelectedHtmlFile(null)}
                      onSave={(doc) => {
                        onAddDoc(doc);
                        setSelectedHtmlFile(null);
                        setShowImport(false);
                        onOpenDoc(doc.id);
                      }}
                    />
                  ) : (
                    <>
                      <label
                        onDragOver={(e) => {
                          e.preventDefault();
                          setFileDropDrag(true);
                        }}
                        onDragLeave={() => setFileDropDrag(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setFileDropDrag(false);
                          void handleUnifiedFiles(Array.from(e.dataTransfer.files || []));
                        }}
                        className={`flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border border-dashed cursor-pointer transition-colors ${
                          fileDropDrag
                            ? "border-[#0071E3] bg-[#0071E3]/[0.06]"
                            : "border-black/12 bg-[#F9F9FB] hover:bg-[#F5F5F7] hover:border-black/25"
                        }`}
                      >
                        {pdfParsing || uploadStatus ? (
                          <Loader2 className="w-6 h-6 text-[#0071E3] animate-spin" />
                        ) : (
                          <FileUp className="w-6 h-6 text-[#1d1d1f] opacity-75" />
                        )}
                        <div className="text-[13.5px] font-medium text-[#1d1d1f]">
                          {pdfParsing
                            ? "正在浏览器内解析 PDF…"
                            : "点击或拖入文件（PDF / Markdown / HTML）"}
                        </div>
                        <p className="text-[11.5px] text-[#86868b] text-center">
                          PDF 在本机解析，支持多选和自动分章。登录后同步原件到个人云端，访客仅存本机。
                        </p>
                        <input
                          type="file"
                          accept=".pdf,.md,.markdown,.html,.htm,.txt,application/pdf,text/markdown,text/html"
                          multiple
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            e.target.value = "";
                            void handleUnifiedFiles(files);
                          }}
                          disabled={pdfParsing || Boolean(uploadStatus)}
                          className="hidden"
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F7] p-1 text-[11.5px]">
                          <span className="px-2 text-[#86868b]">PDF 模式</span>
                          <button
                            type="button"
                            onClick={() => switchPdfImportMode("auto")}
                            className={`rounded-lg py-1 px-2.5 font-medium transition-colors ${
                              pdfImportMode === "auto"
                                ? "bg-white text-[#1d1d1f] shadow-xs"
                                : "text-[#6e6e73] hover:text-[#1d1d1f]"
                            }`}
                          >
                            一键自动
                          </button>
                          <button
                            type="button"
                            onClick={() => switchPdfImportMode("manual")}
                            className={`rounded-lg py-1 px-2.5 font-medium transition-colors ${
                              pdfImportMode === "manual"
                                ? "bg-white text-[#1d1d1f] shadow-xs"
                                : "text-[#6e6e73] hover:text-[#1d1d1f]"
                            }`}
                          >
                            手动选章
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => folderInputRef.current?.click()}
                          disabled={Boolean(uploadStatus) || pdfParsing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5F5F7] text-[#3a3a3e] text-[12px] font-medium hover:bg-[#ECECEF] transition-colors"
                        >
                          <FolderUp className="w-3.5 h-3.5 text-[#6e6e73]" />
                          导入含图 Markdown 文件夹
                        </button>
                      </div>

                      {canSyncLocalFolder && (
                        <div className="flex items-center gap-2 bg-[#F5F5F7] rounded-xl px-3 py-2 text-[12px] border border-transparent focus-within:border-[#0071E3] focus-within:ring-2 focus-within:ring-[#0071E3]/20 transition-colors">
                          <FolderSync className="w-3.5 h-3.5 text-[#86868b] shrink-0" />
                          <input
                            value={folderPath}
                            onChange={(e) => setFolderPath(e.target.value)}
                            placeholder="本机 Markdown 目录绝对路径"
                            className="flex-1 bg-transparent text-[#1d1d1f] focus:outline-none"
                          />
                          <button
                            onClick={() => {
                              setShowImport(false);
                              void handleSyncLocalFolder();
                            }}
                            disabled={syncingFolder || Boolean(uploadStatus)}
                            className="text-[#0071E3] font-medium text-[11.5px] shrink-0"
                          >
                            {syncingFolder ? "同步中…" : "扫描"}
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {pdfParsing && pdfProgress && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px] text-[#6e6e73]">
                        <span>正在解析排版与插图…</span>
                        <span>
                          {pdfProgress.done} / {pdfProgress.total} 页
                        </span>
                      </div>
                      <div className="h-1.5 bg-black/[0.06] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#0071E3] transition-all"
                          style={{
                            width: `${Math.max(
                              5,
                              Math.round((pdfProgress.done / Math.max(1, pdfProgress.total)) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {pdfBook && (
                    <div className="space-y-3.5">
                      {pdfBook.likelyScanned && (
                        <div className="p-3.5 rounded-xl bg-[#F5F5F7] text-[#3a3a3e] text-[12.5px] flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#6e6e73]" />
                          <div>
                            这本 PDF 可能是纯图片扫描件（{pdfBook.totalPages} 页仅提取到{" "}
                            {pdfBook.totalChars} 个字符），建议先 OCR 转成文字版后再导入。
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[11.5px] text-[#6e6e73]">书名</label>
                          <input
                            value={pdfTitle}
                            onChange={(e) => setPdfTitle(e.target.value)}
                            className="apple-input mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[11.5px] text-[#6e6e73]">作者</label>
                          <input
                            value={pdfAuthor}
                            onChange={(e) => setPdfAuthor(e.target.value)}
                            className="apple-input mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[11.5px] text-[#6e6e73]">发布日期（可选）</label>
                          <input
                            value={pdfPublishedAt}
                            onChange={(e) => setPdfPublishedAt(e.target.value)}
                            placeholder="如 2024 或 2026-12-11"
                            className="apple-input mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[11.5px] text-[#6e6e73]">标签</label>
                          <input
                            value={pdfTags}
                            onChange={(e) => setPdfTags(e.target.value)}
                            placeholder="可选，如：创业, AI"
                            className="apple-input mt-1"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[11.5px] text-[#6e6e73]">行业分类</label>
                          <select
                            aria-label="PDF 行业分类"
                            value={pdfCategory}
                            onChange={(e) => setPdfCategory(e.target.value)}
                            className="apple-input mt-1"
                          >
                            <option value="auto">自动识别</option>
                            {INDUSTRY_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <label className="flex items-center gap-2 mt-5 text-[12.5px] text-[#1d1d1f] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={pdfAsBook}
                            onChange={(e) => setPdfAsBook(e.target.checked)}
                            className="accent-[#0071E3] w-3.5 h-3.5"
                          />
                          <span>合并为一本书（阅读页内提供章节导航）</span>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5F5F7] rounded-xl p-2.5 text-[12px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              ["auto", "自动"],
                              ["outline", `目录 (${pdfBook.outline.length})`],
                              ["chunks", "按页数"],
                              ["single", "单篇"],
                            ] as const
                          ).map(([m, label]) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setPdfSplitMode(m)}
                              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors ${
                                pdfSplitMode === m
                                  ? "bg-white text-[#1d1d1f] shadow-xs"
                                  : "text-[#6e6e73] hover:text-[#1d1d1f]"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        {(pdfSplitMode === "chunks" ||
                          (pdfSplitMode === "auto" &&
                            pdfBook.totalPages > 20 &&
                            pdfBook.outline.length < 2)) && (
                          <div className="flex items-center gap-1.5 text-[#6e6e73]">
                            <span>每章</span>
                            <input
                              type="number"
                              min={3}
                              max={80}
                              value={pdfPagesPerChapter}
                              onChange={(e) =>
                                setPdfPagesPerChapter(Math.max(3, Number(e.target.value) || 15))
                              }
                              className="w-14 rounded-lg border border-black/10 bg-white px-2 py-0.5 text-center text-[12px] focus:outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/20 transition-colors"
                            />
                            <span>页</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 bg-[#F5F5F7] rounded-xl px-3 py-2 text-[12px]">
                        <span className="text-[#6e6e73] shrink-0">页码范围（可选）</span>
                        <input
                          value={pdfPageRange}
                          onChange={(e) => setPdfPageRange(e.target.value)}
                          placeholder={`全部 1-${pdfBook.totalPages} 页，如 12-45, 60-80`}
                          className="flex-1 min-w-[160px] rounded-lg border border-black/10 bg-white px-2.5 py-1 text-[12px] text-[#1d1d1f] placeholder:text-[#a1a1a6] focus:outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/20 transition-colors"
                        />
                        {pdfPageRange.trim() && (
                          <span
                            className={`text-[11.5px] shrink-0 tabular-nums ${
                              pdfParsedRange && pdfParsedRange.size > 0
                                ? "text-[#0071E3] font-medium"
                                : "text-[#D70015]"
                            }`}
                          >
                            {pdfParsedRange && pdfParsedRange.size > 0
                              ? `已筛 ${pdfParsedRange.size} / ${pdfBook.totalPages} 页`
                              : "未命中有效页码"}
                          </span>
                        )}
                      </div>

                      <div className="border border-black/[0.08] rounded-xl overflow-hidden">
                        <div className="px-3 py-2 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between text-[12px]">
                          <span className="text-[#3a3a3e]">
                            {pdfChapters.length === 1 ? "共 1 篇" : `共 ${pdfChapters.length} 章`} · 已选{" "}
                            {pdfChapters.filter((c) => isChapterSelected(c.id)).length}{" "}
                            {pdfChapters.length === 1 ? "篇" : "章"}
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setSelectedChapterIds({})}
                              className="text-[#0071E3]"
                            >
                              全选
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const none: Record<string, boolean> = {};
                                pdfChapters.forEach((c) => {
                                  none[c.id] = false;
                                });
                                setSelectedChapterIds(none);
                              }}
                              className="text-[#6e6e73]"
                            >
                              清空
                            </button>
                          </div>
                        </div>
                        <div className="max-h-48 overflow-y-auto divide-y divide-black/[0.05]">
                          {pdfChapters.map((ch) => {
                            const checked = isChapterSelected(ch.id);
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  setSelectedChapterIds((prev) => ({
                                    ...prev,
                                    [ch.id]: !checked,
                                  }))
                                }
                                className="w-full px-3 py-2 text-left hover:bg-[#FAFAFC] flex items-center justify-between gap-2 text-[12px]"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  {checked ? (
                                    <CheckSquare className="w-4 h-4 text-[#0071E3] shrink-0" />
                                  ) : (
                                    <Square className="w-4 h-4 text-[#c7c7cc] shrink-0" />
                                  )}
                                  <span className="truncate font-medium text-[#1d1d1f]">
                                    {ch.title}
                                  </span>
                                </span>
                                <span className="text-[11px] text-[#86868b] shrink-0">
                                  第 {ch.startPage}–{ch.endPage} 页 · {ch.wordCount.toLocaleString()} 词
                                </span>
                              </button>
                            );
                          })}
                          {pdfChapters.length === 0 && (
                            <div className="p-4 text-center text-[12px] text-[#86868b]">
                              未提取到可导入的正文段落
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {importMode === "text" && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[12px] font-medium text-[#6e6e73]">保存类型</span>
                    <div className="inline-flex items-center gap-1 rounded-xl bg-[#F5F5F7] p-1 text-[12px]">
                      <button
                        type="button"
                        onClick={() => setTextKind("article")}
                        className={`rounded-lg py-1 px-3 font-medium transition-colors ${
                          textKind === "article"
                            ? "bg-white text-[#1d1d1f] shadow-xs"
                            : "text-[#6e6e73] hover:text-[#1d1d1f]"
                        }`}
                      >
                        文章
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextKind("ai_note")}
                        className={`rounded-lg py-1 px-3 font-medium transition-colors ${
                          textKind === "ai_note"
                            ? "bg-white text-[#1d1d1f] shadow-xs"
                            : "text-[#6e6e73] hover:text-[#1d1d1f]"
                        }`}
                      >
                        笔记
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1">标题</label>
                      <input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={textKind === "ai_note" ? "笔记标题" : "文章标题"}
                        className="apple-input"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1">标签</label>
                      <input
                        value={tagsInput}
                        onChange={(e) => setTagsInput(e.target.value)}
                        placeholder="逗号分隔（可选）"
                        className="apple-input"
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1">行业分类</label>
                      <select
                        value={textCategory}
                        onChange={(e) => setTextCategory(e.target.value)}
                        className="apple-input"
                      >
                        <option value="auto">自动识别</option>
                        {INDUSTRY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1">正文</label>
                    <textarea
                      rows={8}
                      value={contentInput}
                      onChange={(e) => setContentInput(e.target.value)}
                      placeholder={textKind === "ai_note" ? "粘贴或输入学习笔记，换行分段…" : "粘贴英文或双语正文，换行分段…"}
                      className="apple-input"
                    />
                  </div>
                </>
              )}

              {importError && (
                <div role="alert" className="apple-alert-error text-[12.5px]">
                  {importError}
                </div>
              )}
            </div>

            {(importMode === "text" || (importMode === "file" && pdfBook)) && (
              <div className="px-6 py-4 border-t border-black/[0.06] flex justify-end gap-2 shrink-0">
                <button onClick={() => setShowImport(false)} className="apple-btn">
                  取消
                </button>
                {importMode === "file" && pdfBook ? (
                  <button
                    onClick={handleImportPdfChapters}
                    disabled={pdfParsing || pdfChapters.filter((c) => isChapterSelected(c.id)).length === 0}
                    className="apple-btn-primary"
                  >
                    {pdfAsBook
                      ? `导入为 1 本书（共 ${pdfChapters.filter((c) => isChapterSelected(c.id)).length} 章）`
                      : `导入所选 ${pdfChapters.filter((c) => isChapterSelected(c.id)).length} 篇`}
                  </button>
                ) : (
                  <button onClick={handleCreateDoc} className="apple-btn-primary">
                    保存并阅读
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {editingDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center apple-modal-backdrop p-4"
          onClick={() => setEditingDoc(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="编辑标签与分类"
            className="apple-modal w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 pt-5 pb-4 border-b border-black/[0.06] flex items-center justify-between">
              <h3 className="text-[16px] font-semibold text-[#1d1d1f]">编辑标签与分类</h3>
              <button
                onClick={() => setEditingDoc(null)}
                className="apple-icon-btn !w-7 !h-7"
                aria-label="关闭编辑"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">标题</label>
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="apple-input"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">作者（可选）</label>
                  <input
                    value={editAuthor}
                    onChange={(e) => setEditAuthor(e.target.value)}
                    placeholder="留空则不显示作者"
                    className="apple-input"
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">发布日期（可选）</label>
                  <input
                    value={editPublishedAt}
                    onChange={(e) => setEditPublishedAt(e.target.value)}
                    placeholder="如 2026-12-11 或 2024"
                    className="apple-input"
                  />
                </div>
              </div>
              <div>
                <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">行业分类</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="apple-input"
                >
                  {INDUSTRY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[12px] font-medium text-[#3a3a3e] block mb-1.5">
                  标签（用逗号分隔，最多 6 个）
                </label>
                <input
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  placeholder="如：创业, AI, 产品"
                  className="apple-input"
                />
                {cleanTags(editTags).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {cleanTags(editTags).map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full bg-[#f5f5f7] text-[#5e5e63] text-[11px]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="px-6 py-4 border-t border-black/[0.06] flex justify-end gap-2">
              <button onClick={() => setEditingDoc(null)} className="apple-btn">
                取消
              </button>
              <button onClick={saveEditDialog} className="apple-btn-primary">
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
