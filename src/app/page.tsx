import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LandingPage } from "@/components/LandingPage";

export const metadata: Metadata = {
  title: "LexiTrace · 把英文读透，把生词留住",
  description: "点词即查、生词收藏、间隔复习与多端同步的英文精读工具。",
};

const WORKSPACE_QUERY_KEYS = ["doc", "tab", "auth", "auth_error"];

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const hasWorkspaceParam = WORKSPACE_QUERY_KEYS.some((key) => sp[key] !== undefined);

  if (hasWorkspaceParam) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(sp)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
      else qs.set(key, value);
    }
    redirect(`/app?${qs.toString()}`);
  }

  return <LandingPage />;
}
