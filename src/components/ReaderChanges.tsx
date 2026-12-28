import { useEffect, useRef, useState } from "react";
import { ArrowRight, History, PencilLine, X } from "lucide-react";
import type { DocumentItem, TextChange } from "@/lib/types";
import { undoThrough } from "@/lib/reader-edits";

export type ReaderAction =
  | { mode: "history" }
  | {
      mode: "edit";
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
      selectedText: string;
      contextSentence: string;
    };

export function ReaderChanges({
  action,
  doc,
  dark,
  close,
  save,
}: {
  action: ReaderAction;
  doc: DocumentItem;
  dark: boolean;
  close: () => void;
  save: (changes: TextChange[], restored: boolean) => boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(action.mode === "history" ? "" : action.selectedText);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<number | null>(null);
  const history = doc.meta?.revisions || [];
  const Icon = action.mode === "history" ? History : PencilLine;
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector("textarea")?.focus();
  }, []);
  function apply(changes: TextChange[], restored: boolean) {
    if (!save(changes, restored)) {
      setError("正文已变化、修改过长或跨越了部分标注或格式。请检查原文和选区后重试。");
    } else close();
  }
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label={action.mode === "history" ? "版本历史" : "编辑原文"}
      className={`m-auto rounded-2xl w-[min(480px,92vw)] max-h-[80dvh] shadow-2xl border border-current/10 backdrop:bg-black/30 backdrop:backdrop-blur-[2px] ${
        dark ? "bg-zinc-900 text-zinc-100" : "bg-white text-zinc-900"
      }`}
    >
      <div className="sticky top-0 flex items-center gap-2 border-b border-current/10 px-5 py-3.5 bg-inherit">
        <Icon size={16} className="opacity-70" aria-hidden="true" />
        <strong className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">
          {action.mode === "history" ? "版本历史" : "编辑原文"}
        </strong>
        <button type="button" aria-label="关闭" onClick={close} className="apple-icon-btn !w-7 !h-7">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="p-5 text-sm">
        {action.mode === "history" ? (
          <>
            <p className="text-xs opacity-65">
              {history.length
                ? "最近的正文修改 · 最多保留 50 次"
                : "暂无修改。选中文字并编辑原文后，修改记录会出现在这里。"}
            </p>
            {history.map((entry, index) => (
              <div className="py-4 border-b border-current/10 last:border-0" key={entry.at}>
                <div className="flex justify-between gap-2 items-center text-xs mb-2">
                  <span className="opacity-70 tabular-nums">
                    {new Date(entry.at).toLocaleString("zh-CN")} ·{" "}
                    {entry.restored ? "恢复" : "编辑"}
                  </span>
                  <button
                    type="button"
                    className={`${dark ? "text-[#64D2FF]" : "text-[#0071E3]"} hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40 rounded`}
                    onClick={() => {
                      setTarget(target === index ? null : index);
                      setError("");
                    }}
                  >
                    {target === index ? "取消" : "恢复到修改前"}
                  </button>
                </div>
                {entry.changes.map((c, i) => (
                  <div key={i} className="mb-1 break-words leading-relaxed">
                    <span className="text-xs opacity-60 mr-2 tabular-nums">第 {c.index + 1} 段</span>
                    <del className="decoration-[#FF3B30]/70 opacity-70">{c.before}</del>
                    <ArrowRight size={14} className="inline mx-2 opacity-50" />
                    <span className="bg-[#0071E3]/12 rounded px-1 font-medium">{c.after}</span>
                  </div>
                ))}
                {target === index && (
                  <div className="mt-3 rounded-xl p-3 bg-current/[0.05] border border-current/10 text-xs">
                    撤回本次及之后共 <span className="tabular-nums">{index + 1}</span> 次正文修改。恢复会生成一条新记录。
                    <button
                      type="button"
                      className="apple-btn-primary mt-3"
                      onClick={() => apply(undoThrough(history, index), true)}
                    >
                      确认恢复
                    </button>
                    {error && (
                      <p role="alert" className={`mt-2 ${dark ? "text-[#FF453A]" : "text-[#D70015]"}`}>
                        {error}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </>
        ) : (
          <>
            <blockquote className="border-l-2 border-current/25 pl-3 mb-4 text-sm opacity-70 max-h-32 overflow-auto whitespace-pre-wrap">
              {action.selectedText}
            </blockquote>
            <textarea
              aria-label="替换文本"
              rows={4}
              maxLength={10000}
              placeholder="输入替换文字"
              className="w-full rounded-xl border border-current/20 p-3 bg-transparent focus:outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-[#0071E3]/25 leading-relaxed"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draft.trim() && draft !== action.selectedText) {
                  e.preventDefault();
                  apply(
                    [
                      {
                        index: action.paragraphIndex,
                        start: action.startOffset,
                        before: action.selectedText,
                        after: draft,
                      },
                    ],
                    false
                  );
                }
              }}
            />
            {error && (
              <p role="alert" className={`text-xs mt-2 ${dark ? "text-[#FF453A]" : "text-[#D70015]"}`}>
                {error}
              </p>
            )}
            <div className="flex items-center justify-between gap-3 mt-4">
              <span className="text-xs opacity-60">⌘/Ctrl+Enter 保存 · 保留版本历史</span>
              <button
                type="button"
                className="apple-btn-primary shrink-0 disabled:opacity-40"
                disabled={!draft.trim() || draft === action.selectedText}
                onClick={() =>
                  apply(
                    [
                      {
                        index: action.paragraphIndex,
                        start: action.startOffset,
                        before: action.selectedText,
                        after: draft,
                      },
                    ],
                    false
                  )
                }
              >
                保存修改
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
