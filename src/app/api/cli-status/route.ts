import { NextResponse } from "next/server";
import { detectInstalledCLIs, runLocalCLI } from "@/lib/local-cli";
import { hasJsonContentType, isLocalCliAllowed, isSameOriginRequest } from "@/lib/security";
import type { LocalCLITool } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const available = isLocalCliAllowed(request);
  return NextResponse.json({
    available,
    clis: available ? detectInstalledCLIs() : [],
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !hasJsonContentType(request)) {
    return NextResponse.json({ ok: false, error: "拒绝跨站或非法格式请求" }, { status: 403 });
  }
  if (!isLocalCliAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "本地 CLI 仅在电脑本地运行版可用" },
      { status: 403 }
    );
  }

  try {
    const body = (await request.json()) as {
      tool: LocalCLITool;
      customCommand?: string;
      model?: string;
    };
    const started = Date.now();
    const reply = await runLocalCLI({
      tool: body.tool || "claude",
      customCommand: body.customCommand,
      model: body.model,
      prompt: "Reply with exactly one short sentence in Chinese confirming the local CLI connection works.",
      timeoutMs: 35000,
    });
    return NextResponse.json({
      ok: true,
      elapsedMs: Date.now() - started,
      reply: reply.slice(0, 240),
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "测试失败" },
      { status: 500 }
    );
  }
}
