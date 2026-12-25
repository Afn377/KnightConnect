import type { Metadata } from "next";

export const metadata: Metadata = { title: "Find opportunities" };

export default function OpportunitiesLayout({ children }: LayoutProps<"/opportunities">) {
  return children;
}
