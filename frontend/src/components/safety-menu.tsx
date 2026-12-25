"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Dialog } from "@/components/dialog";
import { api } from "@/lib/api";
import { forgetSuggestions } from "@/lib/suggestions";

const REASONS = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment or abuse" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "impersonation", label: "Impersonation or fake profile" },
  { value: "other", label: "Something else" },
];

const field = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)";
const primary = "rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60";
const secondary = "rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60";
const menuItem = "block w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-100";

type Step = "report" | "reported" | "block" | "blocked";

/**
 * Lets a student report or block someone. Pass `opportunityId` when the post being looked at is
 * theirs, so moderators see it. `onBlocked` runs once the confirmation is closed.
 */
export function SafetyMenu({ studentId, name, opportunityId, onBlocked }: {
  studentId: string;
  name: string;
  opportunityId?: string;
  onBlocked: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [step, setStep] = useState<Step>();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event: MouseEvent | FocusEvent) {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  // Next keeps left pages mounted, so an open menu would still be open on return.
  useLayoutEffect(() => () => setMenuOpen(false), []);

  function open(next: Step) {
    setMenuOpen(false);
    setReason("");
    setDetails("");
    setError("");
    // The menu item is about to go, so closing the dialog should return focus to the menu button.
    trigger.current?.focus();
    setStep(next);
  }

  function close() {
    setStep(undefined);
    if (step === "blocked") onBlocked();
  }

  async function submit(path: string, body: Record<string, string>, next: Step) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) });
      if (next === "blocked") forgetSuggestions();
      setStep(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit("reports/", {
      reported_user: studentId, reason, details: details.trim(),
      ...(opportunityId && { opportunity: opportunityId }),
    }, "reported");
  }

  const alert = error && <p role="alert" className="text-sm text-red-700">{error}</p>;

  return (
    <div ref={menu} className="relative shrink-0">
      <button ref={trigger} type="button" aria-label={`Report or block ${name}`} aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
        className="grid size-9 place-items-center rounded-md text-gray-600 hover:bg-gray-100">
        <Ellipsis aria-hidden="true" size={18} />
      </button>
      {menuOpen && (
        <div className="absolute right-0 z-10 mt-1 w-40 overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg">
          <button type="button" onClick={() => open("report")} className={menuItem}>Report</button>
          <button type="button" onClick={() => open("block")} className={menuItem}>Block</button>
        </div>
      )}

      {step === "report" && (
        <Dialog title={`Report ${name}`} busy={busy} onClose={close}>
          <form onSubmit={report} className="space-y-4 text-sm">
            <p className="text-gray-600">
              Tell the moderators what’s wrong{opportunityId ? " with this student or their post" : ""}. {name} won’t be told who reported them.
            </p>
            <label className="grid gap-1.5 font-medium">
              Reason
              <select required value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} className={field}>
                <option value="">Choose a reason</option>
                {REASONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 font-medium">
              What happened? (optional)
              <textarea rows={4} maxLength={2000} value={details} disabled={busy}
                onChange={(event) => setDetails(event.target.value)} className={field} />
            </label>
            {alert}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={close} className={secondary}>Cancel</button>
              <button type="submit" disabled={busy} className={primary}>{busy ? "Sending…" : "Send report"}</button>
            </div>
          </form>
        </Dialog>
      )}

      {step === "reported" && (
        <Dialog title="Thanks for your report" onClose={close}>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">Our moderators will review it. You can also block {name} so you no longer see each other.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setStep("block")} className={`min-w-0 break-words ${secondary}`}>Block {name}</button>
              <button type="button" onClick={close} className={primary}>Done</button>
            </div>
          </div>
        </Dialog>
      )}

      {step === "block" && (
        <Dialog title={`Block ${name}?`} busy={busy} onClose={close}>
          <div className="space-y-4 text-sm">
            <ul className="list-disc space-y-1.5 pl-5 text-gray-700">
              <li>You won’t see each other’s profiles or posts, and can’t send each other requests.</li>
              <li>Pending requests between you are cancelled.</li>
              <li>If you’re already connected, you both keep the contact details you shared.</li>
            </ul>
            <p className="text-gray-600">{name} won’t be told. You can unblock them from your profile.</p>
            {alert}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={close} className={secondary}>Cancel</button>
              <button type="button" disabled={busy} className={primary}
                onClick={() => void submit("blocks/", { user: studentId }, "blocked")}>
                {busy ? "Blocking…" : "Block"}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {step === "blocked" && (
        <Dialog title={`You blocked ${name}`} onClose={close}>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">
              You won’t see each other on KnightConnect. Changed your mind?{" "}
              <Link href="/profile#blocked" className="text-(--color-scarlet) underline">Manage blocked students</Link>
            </p>
            <button type="button" onClick={close} className={`w-full ${primary}`}>Done</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
