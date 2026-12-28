"use client";

import React, { useCallback, useEffect, useState } from "react";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "确认",
  cancelLabel = "取消",
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby={message ? "confirm-dialog-message" : undefined}
    >
      <div className="absolute inset-0 apple-modal-backdrop" onClick={onCancel} />
      <div className="relative apple-modal w-full max-w-[340px] p-6 space-y-4">
        <div className="space-y-1.5">
          <h3 id="confirm-dialog-title" className="text-[15px] font-semibold text-[#1d1d1f] leading-snug text-balance">{title}</h3>
          {message && (
            <p id="confirm-dialog-message" className="text-[12.5px] leading-relaxed text-[#6e6e73]">{message}</p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            autoFocus={destructive}
            onClick={onCancel}
            className="apple-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071E3]/40"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            autoFocus={!destructive}
            onClick={onConfirm}
            className={
              destructive
                ? "inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[#FF3B30] hover:bg-[#E83228] active:scale-[0.985] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B30]/40 focus-visible:ring-offset-1 text-white text-[13px] font-medium px-4 py-2 transition-all"
                : "apple-btn-primary"
            }
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function useConfirm() {
  const [pending, setPending] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setPending({ opts, resolve });
    });
  }, []);

  const confirmDialog = pending ? (
    <ConfirmDialog
      open
      title={pending.opts.title}
      message={pending.opts.message}
      confirmLabel={pending.opts.confirmLabel || "确认"}
      cancelLabel={pending.opts.cancelLabel || "取消"}
      destructive={pending.opts.destructive !== false}
      onConfirm={() => {
        pending.resolve(true);
        setPending(null);
      }}
      onCancel={() => {
        pending.resolve(false);
        setPending(null);
      }}
    />
  ) : null;

  return { confirm, confirmDialog };
}
