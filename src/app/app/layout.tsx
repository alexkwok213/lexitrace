import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "阅读工作台 · LexiTrace",
};

export default function WorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
