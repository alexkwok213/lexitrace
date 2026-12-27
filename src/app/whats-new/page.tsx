import React, { Suspense } from "react";
import type { Metadata } from "next";
import { WhatsNewView } from "@/components/WhatsNewView";

export const metadata: Metadata = {
  title: "更新说明 · LexiTrace",
  description: "LexiTrace 版本更新记录。",
};

export default function WhatsNewPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white flex items-center justify-center text-sm text-stone-400">
          正在加载更新说明...
        </div>
      }
    >
      <WhatsNewView />
    </Suspense>
  );
}
