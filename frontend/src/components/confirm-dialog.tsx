"use client";

import type { ReactNode } from "react";
import { Dialog } from "./dialog";

/** The Cancel button and the action button at the bottom of a dialog. Without `onConfirm` the action submits a form. */
export function DialogActions({ busy, label, busyLabel, onConfirm, onClose }: {
  busy: boolean;
  label: string;
  busyLabel: string;
  onConfirm?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={busy} onClick={onClose}
        className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">
        Cancel
      </button>
      <button type={onConfirm ? "button" : "submit"} disabled={busy} onClick={onConfirm}
        className="rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60">
        {busy ? busyLabel : label}
      </button>
    </div>
  );
}

/** Asks before something that is hard to take back. */
export function ConfirmDialog({ title, children, label, busyLabel, busy, error, onConfirm, onClose }: {
  title: string;
  children: ReactNode;
  label: string;
  busyLabel: string;
  busy: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2 text-sm text-gray-700">{children}</div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogActions busy={busy} label={label} busyLabel={busyLabel} onConfirm={onConfirm} onClose={onClose} />
      </div>
    </Dialog>
  );
}
