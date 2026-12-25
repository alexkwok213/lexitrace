import { NextResponse } from "next/server";
import { detectInstalledCLIs, runLocalCLI } from "@/lib/local-cli";
import type { LocalCLITool } from "@/lib/types";

export async function GET() {
  const clis = detectInstalledCLIs();
  return NextResponse.json({ clis });
}

export async function POST(request: Request) {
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
