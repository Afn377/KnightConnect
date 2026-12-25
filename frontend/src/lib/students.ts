export type StudentSummary = {
  id: string;
  display_name: string;
  major: string;
  year: string;
  avatar_url: string | null;
};

const YEARS: Record<string, string> = {
  freshman: "Freshman", sophomore: "Sophomore", junior: "Junior", senior: "Senior", grad: "Graduate student",
};

export function studentName({ display_name }: { display_name: string }) {
  return display_name || "Rutgers Student";
}

/** "Computer Science · Junior", or whichever of the two the student filled in. */
export function studentDetails({ major, year }: { major?: string | null; year?: string | null }) {
  return [major, year && YEARS[year]].filter(Boolean).join(" · ");
}
