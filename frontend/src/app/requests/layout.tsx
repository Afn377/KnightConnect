import type { Metadata } from "next";

export const metadata: Metadata = { title: "Connection requests" };

export default function RequestsLayout({ children }: LayoutProps<"/requests">) {
  return children;
}
