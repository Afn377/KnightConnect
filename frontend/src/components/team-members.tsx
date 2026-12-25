"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { studentDetails, studentName } from "@/lib/students";

type Member = {
  id: string;
  display_name: string;
  major: string;
  year: string;
  is_owner: boolean;
  role: { slug: string; name: string } | null;
};

/** The confirmed team on a post. The API shows it only to the owner and accepted members. */
export function TeamMembers({ opportunityId }: { opportunityId: string }) {
  const [retry, setRetry] = useState(0);
  const [members, setMembers] = useState<Member[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<Member[]>(`opportunities/${opportunityId}/team/`, { signal: controller.signal })
      .then((team) => {
        if (controller.signal.aborted) return;
        setMembers(team);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [opportunityId, retry]);

  if (failed) {
    return (
      <div role="alert">
        <p>Could not load the team.</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}
          className="mt-1 text-(--color-scarlet) underline">Try again</button>
      </div>
    );
  }
  if (!members) return <p role="status" className="text-gray-600">Loading team…</p>;

  return (
    <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white px-3">
      {members.map((member) => {
        const part = member.is_owner ? "Posted this" : member.role?.name;
        return (
          <li key={member.id} className="py-2.5">
            <Link href={`/students/${member.id}?post=${opportunityId}`}
              className="break-words font-semibold underline decoration-gray-300 underline-offset-2 hover:text-(--color-scarlet) hover:decoration-current">
              {studentName(member)}
            </Link>
            <p className="break-words text-xs text-gray-600">{[part, studentDetails(member)].filter(Boolean).join(" · ")}</p>
          </li>
        );
      })}
    </ul>
  );
}
