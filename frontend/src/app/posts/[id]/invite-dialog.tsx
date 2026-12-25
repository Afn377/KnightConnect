"use client";

import { useRef, useState, type FormEvent } from "react";
import { DialogActions } from "@/components/confirm-dialog";
import { Dialog } from "@/components/dialog";
import { api, ApiError } from "@/lib/api";
import { studentName, type StudentSummary } from "@/lib/students";
import type { OwnPost } from "../posts-api";
import type { PostRequest } from "./manage-data";

const field = "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-(--color-scarlet)";

export function InviteDialog({ post, student, onSent, onClose }: {
  post: OwnPost;
  student: StudentSummary;
  onSent: (invite: PostRequest) => void;
  onClose: () => void;
}) {
  const sending = useRef(false);
  const [role, setRole] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const invite = await api<PostRequest>("requests/", {
        method: "POST",
        body: JSON.stringify({ opportunity: post.id, recipient: student.id, role: role || null, message: note.trim() }),
      });
      onSent(invite);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Could not send the invite.");
      setBusy(false);
      sending.current = false;
    }
  }

  return (
    <Dialog title={`Invite ${studentName(student)} to your team`} busy={busy} onClose={onClose}>
      <form onSubmit={send} className="space-y-3">
        <label className="grid gap-1.5 text-sm font-medium">
          Role (optional)
          <select className={field} value={role} disabled={busy} onChange={(event) => setRole(event.target.value)}>
            <option value="">Any open role</option>
            {post.roles.map(({ role }) => <option key={role.slug} value={role.slug}>{role.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Add a note (optional)
          <textarea className={field} rows={4} maxLength={500} value={note} disabled={busy} onChange={(event) => setNote(event.target.value)} />
        </label>
        <p className="text-xs text-gray-600">Contact details stay private until they accept your invite.</p>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogActions busy={busy} label="Send invite" busyLabel="Sending…" onClose={onClose} />
      </form>
    </Dialog>
  );
}
