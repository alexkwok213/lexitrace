import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LexiTrace · 词迹 — AI 英文精读与语境溯源知识库",
  description:
    "LexiTrace（词迹）：开源 AI 英文精读与个人知识库，支持双语讲解、划词翻译、词卡跨文章原位回溯与本地 CLI 伴读",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
