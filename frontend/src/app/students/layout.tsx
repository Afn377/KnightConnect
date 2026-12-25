import type { Metadata } from "next";

export const metadata: Metadata = { title: "Student profile" };

export default function StudentsLayout({ children }: LayoutProps<"/students">) {
  return children;
}
