import type { Metadata } from "next";

export const metadata: Metadata = { title: "Your posts" };

export default function PostsLayout({ children }: LayoutProps<"/posts">) {
  return children;
}
