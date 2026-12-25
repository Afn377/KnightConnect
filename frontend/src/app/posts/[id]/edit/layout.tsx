import type { Metadata } from "next";

export const metadata: Metadata = { title: "Edit post" };

export default function EditPostLayout({ children }: LayoutProps<"/posts/[id]/edit">) {
  return children;
}
