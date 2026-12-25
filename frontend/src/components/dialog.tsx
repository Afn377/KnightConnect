"use client";

import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * A native modal dialog that stays open for as long as it is rendered. The browser keeps
 * focus inside it, closes it on Escape, and returns focus to where it was opened from.
 */
export function Dialog({ title, onClose, busy = false, wide = false, children }: {
  title: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Next keeps left pages mounted but hidden, and a hidden open dialog would block the new page.
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={headingId}
      className={`m-auto max-h-[90vh] w-[calc(100%_-_2rem)] overflow-hidden rounded-xl border border-gray-200 bg-white text-left text-gray-900 shadow-xl backdrop:bg-black/60 ${wide ? "max-w-lg" : "max-w-md"}`}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}>
      <div className="max-h-[90vh] overflow-y-auto p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={headingId} className="min-w-0 break-words text-xl font-bold">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose}
            className="-mr-1 shrink-0 rounded p-1 text-gray-600 hover:bg-gray-100 disabled:opacity-60">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
