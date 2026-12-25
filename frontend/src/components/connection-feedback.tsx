"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";

export type Feedback = { was_useful: boolean; comment: string };

/** Asks one participant, once, whether an accepted connection helped. */
export function ConnectionFeedback({ requestId, name, feedback, onSaved }: {
  requestId: string;
  name: string;
  feedback: Feedback | null;
  onSaved: (feedback: Feedback) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const headingId = useId();
  const [useful, setUseful] = useState<boolean>();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || useful === undefined) return;
    setBusy(true);
    setError("");
    try {
      const saved = await api<Feedback>(`requests/${requestId}/feedback/`, {
        method: "POST", body: JSON.stringify({ was_useful: useful, comment: comment.trim() }),
      });
      onSaved({ was_useful: saved.was_useful, comment: saved.comment });
      section.current?.focus();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not send your feedback.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={section} tabIndex={-1} aria-labelledby={headingId} className="mt-5 border-t border-gray-200 pt-4 outline-none">
      <h3 id={headingId} className="font-semibold">Was this connection useful?</h3>
      {feedback ? (
        <div role="status" className="mt-1 text-sm text-gray-600">
          <p>You answered {feedback.was_useful ? "yes" : "no"}. Thanks for telling us.</p>
          {feedback.comment && <p className="mt-1 whitespace-pre-wrap break-words">“{feedback.comment}”</p>}
        </div>
      ) : (
        <form onSubmit={send} className="mt-1 space-y-3">
          <p className="text-xs text-gray-600">
            Did it help you form or grow a team? Only the KnightConnect team sees your answer, not {name}.
          </p>
          <div role="radiogroup" aria-labelledby={headingId} className="flex gap-2">
            {[true, false].map((value) => (
              <label key={String(value)}
                className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 has-checked:border-(--color-scarlet) has-checked:bg-(--color-scarlet-surface)">
                <input type="radio" name={headingId} required disabled={busy} checked={useful === value}
                  onChange={() => setUseful(value)} className="accent-(--color-scarlet)" />
                {value ? "Yes" : "No"}
              </label>
            ))}
          </div>
          {useful !== undefined && (
            <>
              <label className="grid gap-1.5 text-sm font-medium">
                Anything to add? (optional)
                <textarea rows={3} maxLength={1000} value={comment} disabled={busy}
                  onChange={(event) => setComment(event.target.value)}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)" />
              </label>
              <button type="submit" disabled={busy}
                className="w-full rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60">
                {busy ? "Sending…" : "Send feedback"}
              </button>
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </form>
      )}
    </section>
  );
}
