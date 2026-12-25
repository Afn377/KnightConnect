"use client";

import { useId, useState } from "react";
import { api } from "@/lib/api";

/** Turns invites from other teams on or off. Saves as soon as it is changed. */
export function InviteSwitch({ open, onSaved }: { open: boolean; onSaved: (open: boolean) => void }) {
  const hintId = useId();
  const [saving, setSaving] = useState<boolean>();
  const [error, setError] = useState("");

  async function change(next: boolean) {
    if (saving !== undefined) return;
    setSaving(next);
    setError("");
    try {
      const saved = await api<{ open_to_requests: boolean }>("me/", {
        method: "PATCH", body: JSON.stringify({ open_to_requests: next }),
      });
      onSaved(saved.open_to_requests);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save this setting.");
    } finally {
      setSaving(undefined);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <label className="relative flex cursor-pointer items-center justify-between gap-4">
        <span className="text-lg font-bold">Open to invites</span>
        <input type="checkbox" role="switch" aria-describedby={hintId} checked={saving ?? open}
          onChange={(event) => void change(event.target.checked)} className="peer sr-only" />
        <span aria-hidden="true"
          className="flex h-6 w-11 shrink-0 items-center rounded-full bg-gray-500 p-0.5 transition after:size-5 after:rounded-full after:bg-white after:transition peer-checked:bg-(--color-scarlet) peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--color-scarlet)" />
      </label>
      <p id={hintId} className="mt-1 text-sm text-gray-600">
        When this is on, teams can find you in their matches and invite you. You can still browse and send requests when it’s off.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
