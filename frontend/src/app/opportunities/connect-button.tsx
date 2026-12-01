"use client";

import { CircleCheck, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const primary = "rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60";

async function requestError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object") {
    for (const value of Object.values(body)) {
      if (typeof value === "string") return value;
      if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    }
  }
  return "Could not send your request. Please try again.";
}

type Props = {
  opportunity: {
    id: string;
    is_owner: boolean;
    spots_remaining: number;
    status: string;
    expires_at: string | null;
  };
  label: string;
};

export function ConnectButton({ opportunity, label }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const headingId = useId();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [loadedAt] = useState(() => Date.now());

  if (opportunity.is_owner) return null;

  const closed = opportunity.status !== "open" || !opportunity.expires_at ||
    Date.parse(opportunity.expires_at) <= loadedAt;
  const full = opportunity.spots_remaining <= 0;
  const buttonLabel = sent ? "Request sent" : closed ? "Recruiting closed" : full ? "Team full" : label;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || sent || closed || full) return;
    submitting.current = true;
    setBusy(true);
    setError("");

    try {
      const csrfResponse = await fetch(`${API_URL}/api/auth/csrf/`, { credentials: "include" });
      if (!csrfResponse.ok) throw new Error("Could not start your request. Please try again.");
      const { csrf_token: token } = await csrfResponse.json();
      const response = await fetch(`${API_URL}/api/requests/`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": token },
        body: JSON.stringify({ opportunity: opportunity.id, message: note.trim() }),
      });
      if (!response.ok) throw new Error(await requestError(response));
      setSent(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not send your request.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={`${primary} w-full`} disabled={sent || closed || full}
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}>
        {buttonLabel}
      </button>
      <dialog ref={dialog} aria-labelledby={headingId}
        className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-xl border border-gray-200 bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/60"
        onCancel={(event) => {
          if (submitting.current) event.preventDefault();
        }}>
        {sent ? (
          <div className="relative text-center">
            <button type="button" autoFocus aria-label="Close confirmation"
              className="absolute top-0 right-0 rounded p-1 text-gray-600 hover:bg-gray-100"
              onClick={() => dialog.current?.close()}>
              <X aria-hidden="true" size={18} />
            </button>
            <CircleCheck aria-hidden="true" size={32} className="mx-auto mb-3 text-green-700" />
            <h2 id={headingId} className="font-bold">Your connection request is sent!</h2>
            <Link href="/requests" className="mt-2 inline-block text-sm font-medium text-(--color-scarlet) underline">
              View requests
            </Link>
          </div>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <h2 id={headingId} className="font-bold">Send a connection request to the poster?</h2>
            <label className="grid gap-1.5 text-sm font-medium">
              Add a note (optional)
              <textarea autoFocus rows={4} maxLength={500} value={note} disabled={busy}
                onChange={(event) => setNote(event.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 font-normal focus:border-(--color-scarlet) focus:outline-none" />
            </label>
            <p className="text-xs text-gray-600">Your contact details stay private until the poster accepts your request.</p>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => dialog.current?.close()}
                className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">
                Cancel
              </button>
              <button type="submit" disabled={busy} className={primary}>{busy ? "Sending…" : "Confirm"}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
