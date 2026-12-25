import type { Metadata } from "next";

export const metadata: Metadata = { title: "Manage post" };

export default function ManagePostLayout({ children }: LayoutProps<"/posts/[id]">) {
  return children;
}
