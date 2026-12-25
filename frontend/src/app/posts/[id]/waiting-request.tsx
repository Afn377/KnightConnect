import { Puzzle } from "lucide-react";
import { studentName } from "@/lib/students";
import type { PostRequest } from "./manage-data";
import { StudentHeading } from "./student-heading";

/** Someone asking to join this post. */
export function WaitingRequest({ request, postId, busy, disabled, onAnswer }: {
  request: PostRequest;
  postId: string;
  busy: boolean;
  disabled: boolean;
  onAnswer: (answer: "accept" | "decline") => void;
}) {
  const name = studentName(request.sender);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <StudentHeading student={request.sender} postId={postId} />
      <p className="text-sm">{request.role ? <>Wants to join as <strong>{request.role.name}</strong></> : "Wants to join, no role chosen"}</p>
      {request.message && <p className="whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-2.5 text-sm text-gray-700">{request.message}</p>}
      <Fit reasons={request.fit} />
      <div className="mt-auto grid grid-cols-2 gap-2">
        <button type="button" disabled={disabled} onClick={() => onAnswer("decline")} aria-label={`Decline ${name}`}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">Decline</button>
        <button type="button" disabled={disabled} onClick={() => onAnswer("accept")} aria-label={`Accept ${name}`}
          className="rounded-md bg-(--color-scarlet) px-3 py-2 text-sm font-semibold text-white hover:bg-(--color-scarlet-dark) disabled:opacity-60">
          {busy ? "Saving…" : "Accept"}
        </button>
      </div>
    </li>
  );
}

export function Fit({ reasons }: { reasons: { label: string }[] }) {
  if (!reasons.length) return <p className="text-xs text-gray-600">Nothing on their profile lines up with this post yet.</p>;
  return (
    <div className="rounded-lg border border-(--color-scarlet-border) bg-(--color-scarlet-surface) p-2.5">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-(--color-scarlet-dark)">
        <Puzzle aria-hidden="true" size={16} /> Why they fit
      </h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs text-gray-700">
        {reasons.map(({ label }, index) => <li key={index}>{label}</li>)}
      </ul>
    </div>
  );
}
