import type { Metadata } from "next";

export const metadata: Metadata = { title: "Create a post" };

export default function CreatePostLayout({ children }: LayoutProps<"/posts/new">) {
  return children;
}
