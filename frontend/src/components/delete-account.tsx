"use client";

import { useState, type FormEvent } from "react";
import { Dialog } from "@/components/dialog";
import { api } from "@/lib/api";

const CONFIRMATION = "DELETE";

export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmed = typed.trim().toUpperCase() === CONFIRMATION;

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !confirmed) return;
    setBusy(true);
    setError("");
    try {
      await api("me/", { method: "DELETE" });
      // A full page load, so nothing of this account stays in memory.
      window.location.replace("/login");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete your account.");
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-bold">Delete Account</h2>
      <p className="mb-4 mt-1 text-sm text-gray-600">
        Your account is hidden right away and deleted for good after 3 days. Sign in before then to get it back.
      </p>
      <button type="button"
        onClick={() => {
          setTyped("");
          setError("");
          setOpen(true);
        }}
        className="rounded-md border border-red-700 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
        Delete account
      </button>
      {open && (
        <Dialog title="Delete your account?" busy={busy} onClose={() => setOpen(false)}>
          <form onSubmit={deleteAccount} className="space-y-4 text-sm">
            <ul className="list-disc space-y-1.5 pl-5 text-gray-700">
              <li>You are signed out, and your profile and posts are hidden from other students.</li>
              <li>Your pending requests are cancelled, both sent and received. Restoring your account doesn’t bring them back.</li>
              <li>You have 3 days to change your mind: sign in again and your account is restored.</li>
              <li>After that, your profile, posts and connections are deleted for good.</li>
            </ul>
            <label className="grid gap-1.5 font-medium">
              Type {CONFIRMATION} to confirm
              <input value={typed} disabled={busy} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)" />
            </label>
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setOpen(false)}
                className="rounded-md border border-gray-300 bg-white px-3 py-2 font-medium hover:bg-gray-50 disabled:opacity-60">
                Keep my account
              </button>
              <button type="submit" disabled={busy || !confirmed}
                className="rounded-md bg-red-700 px-3 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-60">
                {busy ? "Deleting…" : "Delete my account"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
