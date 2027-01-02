import { spawn, execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { resolveAIConfig } from "@/lib/ai-client";
import { getExpandedPathEnv, resolveBinaryPath } from "@/lib/local-cli";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { hasJsonContentType, isLocalCliAllowed, isSameOriginRequest } from "@/lib/security";
import { assertSafeRemoteUrl } from "@/lib/url-safety";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import type { AISettings, ChatMessage } from "@/lib/types";

import { isHostedDeployment } from "@/lib/deployment";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

function upstreamErrorMessage(status: number): string {
  if (status === 401 || status === 403) return "AI 鉴权失败，请检查 API Key 与模型权限。";
  if (status === 429) return "AI 请求过于频繁或额度不足，请稍后再试。";
  if (status === 404) return "未找到该模型或接口地址，请检查 Base URL 和模型名称。";
  return `AI 服务请求失败（HTTP ${status}）。`;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "拒绝跨站请求" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return Response.json({ error: "请使用 application/json" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 512 * 1024) {
    return Response.json({ error: "请求体过大（上限 512KB）" }, { status: 413 });
  }

  const allowLocalCli = isLocalCliAllowed(request);
  let userId: string | null = null;
  if (isSupabaseConfigured()) {
    const { user } = await getAuthenticatedUser(request).catch(() => ({ user: null }));
    userId = user?.id ?? null;
  }
  const isSignedIn = Boolean(userId);

  const rl = checkRateLimit(
    userId ? `ai-stream:user:${userId}` : `ai-stream:ip:${clientIpFromRequest(request)}`,
    { limit: 40, windowMs: 5 * 60 * 1000 }
  );
  if (!rl.allowed) {
    return Response.json(
      { error: `AI 对话请求过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: {
    docTitle?: string;
    docContent?: string;
    messages?: ChatMessage[];
    image?: string;
    settings?: AISettings;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "请求体不是有效 JSON" }, { status: 400 });
  }

  const docTitle = String(body.docTitle || "").slice(0, 200);
  const docContent = String(body.docContent || "").slice(0, 10000);
  const messages = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const settings = body.settings;

  const cfg = resolveAIConfig(settings, { allowServerEnvKey: allowLocalCli || isSignedIn });
  const selectedEngine = cfg.chatEngine || "http-api";

  const image = body.image;
  if (image !== undefined && (selectedEngine !== "http-api" || messages.at(-1)?.role !== "user" ||
    typeof image !== "string" || image.length > 2400000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(image))) {
    return Response.json({ error: "请使用支持图片的 HTTP API 并重新框选较小的区域。" }, { status: 400 });
  }

  // Fail before opening an SSE stream so clients can handle clear setup prompts without persisting fake replies.
  if (selectedEngine === "local-cli" && !allowLocalCli) {
    return Response.json(
      {
        code: "LOCAL_CLI_UNAVAILABLE",
        error: "本地 CLI 仅在电脑本地运行版可用。网页版请在设置中切换为 HTTP API。",
      },
      { status: 400 }
    );
  }
  if (selectedEngine === "http-api" && !cfg.apiKey) {
    return Response.json(
      {
        code: "AI_NOT_CONFIGURED",
        error: "尚未连接 AI 服务。请在「设置」中填写 API Key，连接后再提问。",
      },
      { status: 400 }
    );
  }

  const systemPrompt = `你是英文阅读伴读助手。用户正在阅读《${docTitle}》。
请基于原文作答，中文为主，专业术语保留英文。回答直接、具体、有条理，善用简短列表与 Markdown，不要奉承或开场寒暄；原文没有的信息请明确说明。
${image ? "用户附上了原版 PDF 框选图，请优先依据图片讲解，公式使用 Unicode 符号，不要输出 LaTeX 标记。" : ""}
原文节选：
${docContent}`;

  const llmMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.quote ? `【引用原文】${m.quote}\n\n${m.content}` : m.content,
    })),
  ];

  const allowPrivate = (() => {
    try {
      const u = new URL(cfg.baseUrl);
      const h = u.hostname.toLowerCase();
      return (
        u.protocol === "http:" &&
        !isHostedDeployment() &&
        (h === "localhost" ||
          h === "127.0.0.1" ||
          h === "::1" ||
          h.endsWith(".local") ||
          h.startsWith("192.168.") ||
          h.startsWith("10.") ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(h))
      );
    } catch {
      return false;
    }
  })();

  // Pre-validate HTTP upstream URL (DNS + SSRF checks) before opening stream.
  if (selectedEngine !== "local-cli") {
    try {
      await assertSafeRemoteUrl(cfg.baseUrl, {
        allowPrivateNetwork: allowPrivate,
        allowCustomPort: allowPrivate,
        requireHttps: Boolean(isHostedDeployment()),
      });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "接口地址不安全或无法解析" },
        { status: 400 }
      );
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        try {
          controller.enqueue(sseEncode(payload));
        } catch {
          // stream closed by client
        }
      };
      const finish = () => {
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const combinedAbort = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(58_000),
      ]);

      try {
        if (selectedEngine === "local-cli") {
          const tool = cfg.cliTool || "claude";
          send({ type: "meta", engineUsed: `local-cli:${tool}` });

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
            codexOutFile = path.join(
              os.tmpdir(),
              `lexitrace-codex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.txt`
            );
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
            let settled = false;

            const timer = setTimeout(() => {
              if (settled) return;
              child.kill("SIGKILL");
            }, 120_000);

            const onAbort = () => {
              child.kill("SIGTERM");
            };
            request.signal.addEventListener("abort", onAbort, { once: true });

            child.stdout.on("data", (chunk: Buffer) => {
              if (codexOutFile) return;
              const text = chunk.toString("utf-8");
              if (text) {
                streamedChars += text.length;
                send({ type: "delta", text });
              }
            });
            child.stderr.on("data", (chunk: Buffer) => {
              stderr += chunk.toString("utf-8");
            });
            child.on("error", (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              request.signal.removeEventListener("abort", onAbort);
              reject(new Error(`启动本地 CLI 失败：${err.message}`));
            });
            child.on("close", (code) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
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
                if (request.signal.aborted) {
                  resolve();
                  return;
                }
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

          if (!request.signal.aborted) send({ type: "done" });
          finish();
          return;
        }

        if (cfg.provider === "gemini") {
          send({ type: "meta", engineUsed: `gemini:${cfg.model}` });
          const base = cfg.baseUrl.replace(/\/$/, "");
          const url = `${base}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`;
          const contents = llmMessages
            .filter((m) => m.role !== "system")
            .map((m, index, all) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }, ...(image && index === all.length - 1
                ? [{ inlineData: { mimeType: "image/jpeg", data: image.split(",")[1] } }] : [])],
            }));

          const upstream = await fetch(url, {
            method: "POST",
            redirect: "manual",
            headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
            signal: combinedAbort,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.3 },
            }),
          });

          if (!upstream.ok || !upstream.body) {
            throw new Error(upstreamErrorMessage(upstream.status));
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
                const parts = json?.candidates?.[0]?.content?.parts;
                const text = Array.isArray(parts)
                  ? parts.map((p: { text?: string }) => p?.text || "").join("")
                  : "";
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

        send({ type: "meta", engineUsed: `openai-compatible:${cfg.model}` });
        const base = cfg.baseUrl.replace(/\/$/, "");
        const url = `${base}/chat/completions`;
        const upstream = await fetch(url, {
          method: "POST",
          redirect: "manual",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          signal: combinedAbort,
          body: JSON.stringify({
            model: cfg.model,
            messages: image ? llmMessages.map((m, i) => i === llmMessages.length - 1
              ? { ...m, content: [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: image } }] }
              : m) : llmMessages,
            temperature: 0.3,
            stream: true,
          }),
        });

        if (!upstream.ok || !upstream.body) {
          throw new Error(upstreamErrorMessage(upstream.status));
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
              if (delta?.content) send({ type: "delta", text: delta.content });
            } catch {
              // ignore keepalive / non-JSON lines
            }
          }
        }

        send({ type: "done" });
        finish();
      } catch (err) {
        if (err instanceof Error && (err.name === "AbortError" || request.signal.aborted)) {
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
