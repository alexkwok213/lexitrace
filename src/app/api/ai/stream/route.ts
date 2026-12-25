import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { resolveAIConfig } from "@/lib/ai-client";
import { getExpandedPathEnv, resolveBinaryPath } from "@/lib/local-cli";
import type { AISettings, ChatMessage } from "@/lib/types";
import { execFileSync } from "child_process";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function detectMacSystemProxy(): string | null {
  if (process.platform !== "darwin") return null;
  if (process.env.HTTPS_PROXY || process.env.https_proxy) {
    return process.env.HTTPS_PROXY || process.env.https_proxy || null;
  }
  try {
    const out = execFileSync("scutil", ["--proxy"], {
      timeout: 1200,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const enabled = /HTTPSEnable\s*:\s*1/.test(out) || /HTTPEnable\s*:\s*1/.test(out);
    if (!enabled) return null;
    const host = (out.match(/HTTPSProxy\s*:\s*(\S+)/) || out.match(/HTTPProxy\s*:\s*(\S+)/))?.[1];
    const port = (out.match(/HTTPSPort\s*:\s*(\d+)/) || out.match(/HTTPPort\s*:\s*(\d+)/))?.[1];
    if (host && port) return `http://${host}:${port}`;
  } catch {
    // ignore
  }
  return null;
}

function sseEncode(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

export async function POST(request: Request) {
  const body = (await request.json()) as {
    docTitle: string;
    docContent: string;
    messages: ChatMessage[];
    quote?: string;
    settings?: AISettings;
  };

  const { docTitle, docContent, messages, settings } = body;
  const cfg = resolveAIConfig(settings);
  const selectedEngine = cfg.chatEngine || "http-api";

  const systemPrompt = `你是「LexiTrace · 词迹」的 AI 精读伴读助手。
用户正在阅读文档：《${docTitle}》。
以下是文档正文供你参考（回答要紧密结合文档内容，中文为主，专业术语保留英文，善用清晰的 Markdown 排版）：
---
${(docContent || "").slice(0, 9500)}
---`;

  const llmMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.slice(-10).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.quote ? `【引用原文】${m.quote}\n\n${m.content}` : m.content,
    })),
  ];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(sseEncode(payload));
        } catch {
          // stream already closed by client abort
        }
      };

      const finish = () => {
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      try {
        // 1. LOCAL CLI STREAMING
        if (selectedEngine === "local-cli") {
          const tool = cfg.cliTool || "claude";
          const engineLabel = `local-cli:${tool}`;
          send({ type: "meta", engineUsed: engineLabel });

          const combinedPrompt = llmMessages
            .map((m) =>
              m.role === "system"
                ? `[System Instructions]\n${m.content}`
                : m.role === "assistant"
                ? `[Assistant]\n${m.content}`
                : `[User]\n${m.content}`
            )
            .join("\n\n---\n\n");

          const sysProxy = detectMacSystemProxy();
          const env: NodeJS.ProcessEnv = {
            ...process.env,
            PATH: getExpandedPathEnv(),
            NO_COLOR: "1",
            TERM: "dumb",
            ...(sysProxy
              ? {
                  HTTP_PROXY: process.env.HTTP_PROXY || sysProxy,
                  HTTPS_PROXY: process.env.HTTPS_PROXY || sysProxy,
                  http_proxy: process.env.http_proxy || sysProxy,
                  https_proxy: process.env.https_proxy || sysProxy,
                }
              : {}),
          };
          delete env.CLAUDECODE;

          let cmd = "";
          let args: string[] = [];
          let stdinPayload: string | null = combinedPrompt;
          let codexOutFile: string | null = null;

          if (tool === "claude") {
            cmd = resolveBinaryPath(cfg.cliCustomCommand || "claude") || "";
            if (!cmd) throw new Error("未找到本机 claude 命令");
            args = ["-p", "--output-format", "text", "--no-session-persistence"];
            if (cfg.cliModel?.trim()) args.push("--model", cfg.cliModel.trim());
            if (cfg.cliAllowWorkspaceRead && cfg.cliWorkspaceDir && fs.existsSync(cfg.cliWorkspaceDir)) {
              args.push("--add-dir", cfg.cliWorkspaceDir, "--allowedTools", "Read,Glob,Grep");
            } else {
              args.push("--tools", "");
            }
          } else if (tool === "codex") {
            cmd = resolveBinaryPath(cfg.cliCustomCommand || "codex") || "";
            if (!cmd) throw new Error("未找到本机 codex 命令");
            codexOutFile = path.join(os.tmpdir(), `lexitrace-codex-${Date.now()}.txt`);
            args = [
              "exec",
              "--skip-git-repo-check",
              "--config",
              'approval_policy="never"',
              "-o",
              codexOutFile,
            ];
            if (cfg.cliModel?.trim()) args.push("-m", cfg.cliModel.trim());
            args.push("-");
          } else if (tool === "gemini") {
            cmd = resolveBinaryPath(cfg.cliCustomCommand || "gemini") || "";
            if (!cmd) throw new Error("未找到本机 gemini 命令");
            args = ["--skip-trust"];
            if (cfg.cliModel?.trim()) args.push("-m", cfg.cliModel.trim());
            args.push("-p", "请严格遵循上述输入内容的要求直接作答。");
          } else if (tool === "agy") {
            cmd = resolveBinaryPath(cfg.cliCustomCommand || "agy") || "";
            if (!cmd) throw new Error("未找到本机 agy 命令");
            args = ["--output-format", "text", "--disable-slash-commands", "--effort", "low"];
            if (cfg.cliModel?.trim()) args.push("--model", cfg.cliModel.trim());
            if (cfg.cliAllowWorkspaceRead && cfg.cliWorkspaceDir && fs.existsSync(cfg.cliWorkspaceDir)) {
              args.push("--add-dir", cfg.cliWorkspaceDir);
            }
            args.push("--print", combinedPrompt);
            stdinPayload = null;
          } else {
            const raw = (cfg.cliCustomCommand || "").trim();
            if (!raw) throw new Error("请填写自定义本地 CLI 命令");
            const parts = raw.split(/\s+/);
            cmd = resolveBinaryPath(parts[0]) || parts[0];
            args = parts.slice(1);
          }

          const cwd =
            cfg.cliAllowWorkspaceRead && cfg.cliWorkspaceDir && fs.existsSync(cfg.cliWorkspaceDir)
              ? cfg.cliWorkspaceDir
              : process.cwd();

          await new Promise<void>((resolve, reject) => {
            const child = spawn(cmd, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
            let stderr = "";
            let streamedChars = 0;

            const onAbort = () => {
              child.kill("SIGTERM");
              resolve();
            };
            request.signal.addEventListener("abort", onAbort, { once: true });

            child.stdout.on("data", (chunk: Buffer) => {
              if (codexOutFile) return; // codex writes clean output to codexOutFile
              const text = chunk.toString("utf-8");
              if (text) {
                streamedChars += text.length;
                send({ type: "delta", text });
              }
            });

            child.stderr.on("data", (chunk: Buffer) => {
              stderr += chunk.toString("utf-8");
            });

            child.on("error", (err) => reject(new Error(`启动本地 CLI 失败：${err.message}`)));

            child.on("close", (code) => {
              request.signal.removeEventListener("abort", onAbort);
              if (codexOutFile && fs.existsSync(codexOutFile)) {
                try {
                  const fileOut = fs.readFileSync(codexOutFile, "utf-8").trim();
                  fs.unlinkSync(codexOutFile);
                  if (fileOut) {
                    streamedChars += fileOut.length;
                    send({ type: "delta", text: fileOut });
                  }
                } catch {}
              }
              if (code !== 0 && streamedChars === 0) {
                reject(
                  new Error(`本地 CLI (${tool}) 返回错误 (exit ${code})：${stderr.trim().slice(0, 240)}`)
                );
                return;
              }
              resolve();
            });

            if (stdinPayload !== null) child.stdin.write(stdinPayload, "utf-8");
            child.stdin.end();
          });

          send({ type: "done" });
          finish();
          return;
        }

        // 2. MOCK DEMO STREAMING (when no API Key configured)
        if (!cfg.apiKey) {
          send({ type: "meta", engineUsed: "demo" });
          const demoText =
            `（演示模式：尚未配置 API Key 或本地 CLI）\n\n我已挂载《${docTitle}》全文。你可以在左下角 **「AI 设置与导出」** 配置 HTTP API 或本地 CLI（如 Antigravity \`agy\`），立刻启用真实流式伴读体验！`;
          for (const ch of demoText) {
            send({ type: "delta", text: ch });
            await new Promise((r) => setTimeout(r, 14));
          }
          send({ type: "done" });
          finish();
          return;
        }

        // 3. GEMINI NATIVE STREAMING SSE
        if (cfg.provider === "gemini") {
          send({ type: "meta", engineUsed: `gemini:${cfg.model}` });
          const base = cfg.baseUrl.replace(/\/$/, "");
          const url = `${base}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`;
          const contents = llmMessages
            .filter((m) => m.role !== "system")
            .map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            }));

          const upstream = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: request.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.3 },
            }),
          });

          if (!upstream.ok || !upstream.body) {
            const errText = await upstream.text().catch(() => "");
            throw new Error(`Gemini API 错误 (${upstream.status}): ${errText.slice(0, 200)}`);
          }

          const reader = upstream.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith("data:")) continue;
              const payloadStr = trimmed.slice(5).trim();
              if (!payloadStr || payloadStr === "[DONE]") continue;
              try {
                const json = JSON.parse(payloadStr);
                const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) send({ type: "delta", text });
              } catch {
                // ignore partial chunk
              }
            }
          }

          send({ type: "done" });
          finish();
          return;
        }

        // 4. OPENAI-COMPATIBLE STREAMING SSE (OpenAI, DeepSeek, OpenRouter, etc.)
        send({ type: "meta", engineUsed: `openai-compatible:${cfg.model}` });
        const base = cfg.baseUrl.replace(/\/$/, "");
        const url = `${base}/chat/completions`;
        const upstream = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          signal: request.signal,
          body: JSON.stringify({
            model: cfg.model,
            messages: llmMessages,
            temperature: 0.3,
            stream: true,
          }),
        });

        if (!upstream.ok || !upstream.body) {
          const errText = await upstream.text().catch(() => "");
          throw new Error(`AI API 错误 (${upstream.status}): ${errText.slice(0, 200)}`);
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payloadStr = trimmed.slice(5).trim();
            if (!payloadStr || payloadStr === "[DONE]") continue;
            try {
              const json = JSON.parse(payloadStr);
              const delta = json?.choices?.[0]?.delta;
              if (delta?.reasoning_content) {
                send({ type: "thinking", text: delta.reasoning_content });
              }
              if (delta?.content) {
                send({ type: "delta", text: delta.content });
              }
            } catch {
              // ignore non-JSON SSE keepalive lines
            }
          }
        }

        send({ type: "done" });
        finish();
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          finish();
          return;
        }
        send({
          type: "error",
          message: err instanceof Error ? err.message : "流式请求失败",
        });
        finish();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
