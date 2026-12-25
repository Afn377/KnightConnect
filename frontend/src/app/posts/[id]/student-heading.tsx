import Link from "next/link";
import { StudentAvatar } from "@/components/student-avatar";
import { studentDetails, studentName, type StudentSummary } from "@/lib/students";

/** A student's name, linked to their profile, with their major and year. */
export function StudentHeading({ student, postId, onOpen }: { student: StudentSummary; postId: string; onOpen?: () => void }) {
  const name = studentName(student);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <StudentAvatar name={name} url={student.avatar_url} size={40} />
      <div className="min-w-0">
        <h3 className="break-words font-bold">
          <Link href={`/students/${student.id}?post=${postId}&from=posts`} onClick={onOpen}
            className="underline decoration-gray-300 underline-offset-2 hover:text-(--color-scarlet)">{name}</Link>
        </h3>
        <p className="break-words text-xs text-gray-600">{studentDetails(student) || "Rutgers student"}</p>
      </div>
    </div>
  );
}
