"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Bookmark, BookOpen, Check, ExternalLink, FileCode2, FileText, Globe, NotebookPen, Pencil, Trash2, X } from "lucide-react";
import { formatImportTime, getCleanCardSubtitle, getDocContentType } from "@/lib/doc-meta";
import { formatPublishedAt } from "@/lib/publish-date";
import type { DocumentItem, ReadingProgress } from "@/lib/types";
import styles from "./LibraryList.module.css";

export type LibrarySort = "imported" | "published" | "updated" | "title" | "progress" | "category";

export function progressValue(doc: DocumentItem, progress?: ReadingProgress) {
  const percent = progress?.progressPercent || 0;
  return doc.status === "done" || percent >= 98 ? 100 : Math.max(0, Math.round(percent));
}

export function fileType(doc: DocumentItem) {
  if (doc.meta?.htmlFileName) return { label: "HTML", Icon: FileCode2, color: "#1d1d1f", bg: "#F5F5F7" };
  if (getDocContentType(doc) === "book") return { label: "书籍", Icon: BookOpen, color: "#1d1d1f", bg: "#F5F5F7" };
  if (doc.kind === "ai_note") return { label: "笔记", Icon: NotebookPen, color: "#1d1d1f", bg: "#F5F5F7" };
  if (doc.sourceUrl && /^https?:\/\//i.test(doc.sourceUrl)) return { label: "网页", Icon: Globe, color: "#1d1d1f", bg: "#F5F5F7" };
  return { label: "文章", Icon: FileText, color: "#1d1d1f", bg: "#F5F5F7" };
}

interface ListProps {
  docs: DocumentItem[];
  categories: Map<string, string>;
  progress: Record<string, ReadingProgress>;
  marks: Map<string, { words: number; sentences: number }>;
  learningVocab?: Map<string, { total: number; words: string[] }>;
  sort: LibrarySort;
  ascending: boolean;
  onSort: (field: LibrarySort) => void;
  onRead: (id: string) => void;
  onEdit: (doc: DocumentItem) => void;
  onBookmark: (id: string) => void;
  onBookmarkMany: (ids: string[], bookmarked: boolean) => void;
  onRemove: (docs: DocumentItem[]) => Promise<boolean>;
}

export function LibraryList({ docs, categories, progress, marks, learningVocab, sort, ascending, onSort, onRead, onEdit, onBookmark, onBookmarkMany, onRemove }: ListProps) {
  const [checked, setChecked] = useState(new Set<string>());
  const selected = docs.filter(d => checked.has(d.id));
  const all = selected.length === docs.length;
  const allSaved = selected.every(d => d.bookmarked);
  const clear = () => setChecked(new Set());
  const sorted = (field: LibrarySort) => sort === field ? ascending ? "ascending" : "descending" : "none";
  const header = (field: LibrarySort, label: string) => {
    const Arrow = ascending ? ArrowUp : ArrowDown;
    return <button type="button" onClick={() => onSort(field)} className="inline-flex items-center gap-1 hover:text-[#0071e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded">
      {label}{sort === field && <Arrow size={13} />}
    </button>;
  };
  const dateField = sort === "published" ? "published" : sort === "updated" ? "updated" : "imported";
  const dateHeaderLabel =
    dateField === "published" ? "发布日期" : dateField === "updated" ? "更新时间" : "导入时间";
  return <div className={styles.frame}>
    {selected.length > 0 && <div className={styles.batch}>
      <span className="font-medium tabular-nums">已选 {selected.length} 项</span>
      <button type="button" onClick={() => { onBookmarkMany(selected.map(d => d.id), !allSaved); clear(); }}>
        <Bookmark size={14} />{allSaved ? "取消收藏" : "收藏"}
      </button>
      <button type="button" className="text-[#D70015] active:scale-[0.97]" onClick={async () => { if (await onRemove(selected)) clear(); }}><Trash2 size={14} />删除</button>
      <button type="button" aria-label="取消选择" className="ml-auto" onClick={clear}><X size={16} /></button>
    </div>}
    <table className={styles.table} aria-label="文库文件">
      <thead>
        <tr>
          <th className={styles.selection}><input type="checkbox" aria-label="全选当前结果" checked={all}
            ref={el => { if (el) el.indeterminate = !all && selected.length > 0; }}
            onChange={() => all ? clear() : setChecked(new Set(docs.map(d => d.id)))} /></th>
          <th aria-sort={sorted("title")}>{header("title", "名称")}</th>
          <th className={styles.category} aria-sort={sorted("category")}>{header("category", "分类")}</th>
          <th className={styles.progress} aria-sort={sorted("progress")}>{header("progress", "阅读进度")}</th>
          <th className={styles.date} aria-sort={sorted(dateField)}>{header(dateField, dateHeaderLabel)}</th>
          <th className={styles.actions}>操作</th>
        </tr>
      </thead>
      <tbody>{docs.map(doc => {
        const { label, Icon, color, bg } = fileType(doc);
        const percent = progressValue(doc, progress[doc.id]);
        const status = percent === 100 ? "已读完" : percent ? percent + "%" : doc.status === "reading" ? "阅读中" : "未读";
        const source = doc.meta?.htmlFileName || getCleanCardSubtitle(doc);
        const publishedLabel = formatPublishedAt(doc.meta?.publishedAt);
        const date = dateField === "updated" ? doc.updatedAt : doc.createdAt;
        const count = marks.get(doc.id);
        const countText = (count?.words || 0) + (count?.sentences || 0);
        const lv = learningVocab?.get(doc.id);
        const checkedRow = checked.has(doc.id);
        return <tr
          key={doc.id}
          data-selected={checkedRow}
          tabIndex={0}
          onClick={() => onRead(doc.id)}
          onKeyDown={e => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onRead(doc.id);
            }
          }}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0071E3]/40"
        >
          <td onClick={e => e.stopPropagation()} className={styles.selection}>
            <input type="checkbox" checked={checkedRow} aria-label={`选择 ${doc.title}`} onChange={() => {
              const next = new Set(checked);
              if (checkedRow) next.delete(doc.id); else next.add(doc.id);
              setChecked(next);
            }} />
          </td>
          <td>
            <div className="flex items-center gap-3 min-w-0">
              <span className={styles.icon} style={{ background: bg, color }}><Icon size={19} strokeWidth={1.8} /></span>
              <div className="min-w-0">
                <button type="button" title={doc.title} className={`${styles.title} focus-visible:outline-none focus-visible:underline`}>{doc.title}</button>
                <div className={`${styles.sub} tabular-nums`}>
                  <span>{label}</span>
                  {source && <span className="truncate" title={source}>{source}</span>}
                  {publishedLabel && dateField !== "published" && (
                    <span title={`发布日期：${publishedLabel}`}>发布 {publishedLabel}</span>
                  )}
                  <span className={styles.size}>{doc.bodyDeferred && !doc.meta?.paragraphCount ? "按需加载" : `${doc.meta?.paragraphCount ?? doc.paragraphs.length} 段`}{countText ? ` · ${countText} 处标注` : ""}</span>
                  {lv && lv.total > 0 && (
                    <span
                      title={`以读代背 · 含在学生词：${lv.words.join(", ")}`}
                      className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#0071E3]/[0.08] text-[#0071E3] font-medium text-[11px] tabular-nums"
                    >
                      含 {lv.total} 个在学生词
                    </span>
                  )}
                  <span className={styles.mobileStatus}>{status}</span>
                  {label === "网页" && <a href={doc.sourceUrl} target="_blank" rel="noreferrer" title="打开原始网页" aria-label="打开原始网页" onClick={e => e.stopPropagation()}><ExternalLink size={12} /></a>}
                </div>
              </div>
            </div>
          </td>
          <td className={styles.category}><span className={styles.badge}>{categories.get(doc.id)}</span></td>
          <td className={styles.progress}>
            <div className="flex items-center gap-2 tabular-nums">
              {percent === 100 ? <Check size={14} className="text-[#1d1d1f]" /> :
                <span className={styles.track}><span style={{ width: percent + "%" }} /></span>}
              {status}
            </div>
          </td>
          <td className={`${styles.date} tabular-nums`}>
            {dateField === "published" ? (
              <span title={`导入时间：${new Date(doc.createdAt).toLocaleString("zh-CN")}`}>
                {publishedLabel || "—"}
              </span>
            ) : (
              <time dateTime={date} title={new Date(date).toLocaleString("zh-CN")}>{formatImportTime(date)}</time>
            )}
          </td>
          <td className={styles.actions} onClick={e => e.stopPropagation()}>
            <div className="flex justify-end">
              <button type="button" className="apple-icon-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" title={doc.bookmarked ? "取消收藏" : "收藏"} aria-label={doc.bookmarked ? "取消收藏" : "收藏"} aria-pressed={doc.bookmarked} onClick={() => onBookmark(doc.id)}>
                <Bookmark size={16} className={doc.bookmarked ? "text-[#0071e3]" : ""} fill={doc.bookmarked ? "currentColor" : "none"} />
              </button>
              <button type="button" className="apple-icon-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40" title="编辑标签与分类" aria-label="编辑标签与分类" onClick={() => onEdit(doc)}><Pencil size={15} /></button>
              <button type="button" className="apple-icon-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B30]/40 hover:!text-[#D70015] active:scale-[0.95]" title="删除" aria-label="删除文章" onClick={() => void onRemove([doc])}><Trash2 size={15} /></button>
            </div>
          </td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
