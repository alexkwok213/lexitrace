import { runLocalCLI } from "./local-cli";
import { assertSafeRemoteUrl, fetchSafeBuffer } from "./url-safety";
import type { AISettings, EngineMode } from "./types";

import { isHostedDeployment } from "@/lib/deployment";
interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type AICallPurpose = "lookup" | "chat";

export class AIConfigError extends Error {
  code = "AI_NOT_CONFIGURED";
  status = 400;
  constructor(message = "尚未连接 AI 服务，请在设置中填写 API Key。") {
    super(message);
    this.name = "AIConfigError";
  }
}

export class AIProviderError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "AIProviderError";
    this.status = status;
  }
}

export interface CallLLMOptions {
  allowServerEnvKey?: boolean;
  allowLocalCli?: boolean;
  signal?: AbortSignal;
  jsonMode?: boolean;
  maxTokens?: number;
}

export function resolveAIConfig(
  userSettings?: AISettings,
  opts?: { allowServerEnvKey?: boolean }
): AISettings {
  const allowServerEnvKey = opts?.allowServerEnvKey ?? !isHostedDeployment();
  const envKey = allowServerEnvKey
    ? process.env.AI_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || ""
    : "";
  const userKey = userSettings?.apiKey?.trim() || "";

  const envProvider: AISettings["provider"] =
    process.env.AI_PROVIDER === "gemini" || (!process.env.OPENAI_API_KEY && Boolean(process.env.GEMINI_API_KEY))
      ? "gemini"
      : "openai-compatible";

  const effectiveProvider = userKey ? userSettings?.provider : envKey ? envProvider : userSettings?.provider;
  const provider = effectiveProvider || "openai-compatible";

  return {
    provider,
    apiKey: userKey || envKey.trim(),
    baseUrl:
      userSettings?.baseUrl?.trim() ||
      (allowServerEnvKey ? process.env.AI_BASE_URL : "") ||
      (provider === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta"
        : "https://api.openai.com/v1"),
    model:
      userSettings?.model?.trim() ||
      (allowServerEnvKey ? process.env.AI_MODEL : "") ||
      (provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini"),
    lookupEngine: userSettings?.lookupEngine || "http-api",
    chatEngine: userSettings?.chatEngine || "http-api",
    cliTool: userSettings?.cliTool || "claude",
    cliCustomCommand: userSettings?.cliCustomCommand || "",
    cliModel: userSettings?.cliModel || "",
    cliAllowWorkspaceRead: Boolean(userSettings?.cliAllowWorkspaceRead),
    cliWorkspaceDir: userSettings?.cliWorkspaceDir || process.env.LEXITRACE_MD_DIR || "",
  };
}

function buildCombinedPromptForCLI(messages: LLMMessage[]): string {
  return messages
    .map((m) => {
      if (m.role === "system") return `[System Instructions]\n${m.content}`;
      if (m.role === "assistant") return `[Assistant]\n${m.content}`;
      return `[User]\n${m.content}`;
    })
    .join("\n\n---\n\n");
}

function isLocalPrivateBaseUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    const h = u.hostname.toLowerCase();
    return (
      u.protocol === "http:" &&
      !isHostedDeployment() &&
      (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local") || h.startsWith("192.168.") || h.startsWith("10.") || /^172\.(1[6-9]|2\d|3[01])\./.test(h))
    );
  } catch {
    return false;
  }
}

function providerErrorFromStatus(status: number): AIProviderError {
  if (status === 401 || status === 403) {
    return new AIProviderError("AI 鉴权失败，请检查 API Key 与模型权限。", 401);
  }
  if (status === 429) {
    return new AIProviderError("AI 请求过于频繁或额度不足，请稍后再试。", 429);
  }
  if (status === 404) {
    return new AIProviderError("未找到该模型或接口地址，请检查 Base URL 和模型名称。", 404);
  }
  return new AIProviderError(`AI 服务请求失败（HTTP ${status}）。`, status >= 500 ? 502 : status);
}

export async function callLLM(
  messages: LLMMessage[],
  settings?: AISettings,
  purpose: AICallPurpose = "chat",
  opts?: CallLLMOptions
): Promise<{ text: string; usedMock: boolean; engineUsed: string }> {
  const allowLocalCli = opts?.allowLocalCli ?? !isHostedDeployment();
  const allowServerEnvKey = opts?.allowServerEnvKey ?? !isHostedDeployment();
  const cfg = resolveAIConfig(settings, { allowServerEnvKey });
  const selectedEngine: EngineMode =
    purpose === "lookup" ? cfg.lookupEngine || "http-api" : cfg.chatEngine || "http-api";

  if (selectedEngine === "local-cli") {
    if (!allowLocalCli) {
      throw new AIConfigError("本地 CLI 仅在电脑本地运行版可用，网页版请改用 HTTP API。");
    }
    const prompt = buildCombinedPromptForCLI(messages);
    const text = await runLocalCLI({
      tool: cfg.cliTool || "claude",
      customCommand: cfg.cliCustomCommand,
      model: cfg.cliModel,
      allowWorkspaceRead: purpose === "chat" && Boolean(cfg.cliAllowWorkspaceRead),
      workspaceDir: cfg.cliWorkspaceDir,
      prompt,
      timeoutMs: purpose === "lookup" ? 45000 : 120000,
    });
    return { text, usedMock: false, engineUsed: `local-cli:${cfg.cliTool || "claude"}` };
  }

  if (!cfg.apiKey) {
    throw new AIConfigError();
  }

  const allowPrivate = isLocalPrivateBaseUrl(cfg.baseUrl);
  const safeBase = await assertSafeRemoteUrl(cfg.baseUrl, {
    allowPrivateNetwork: allowPrivate,
    allowCustomPort: allowPrivate,
    requireHttps: Boolean(isHostedDeployment()),
  });

  if (cfg.provider === "gemini") {
    const base = safeBase.toString().replace(/\/$/, "");
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const systemMsg = messages.find((m) => m.role === "system")?.content;
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    try {
      const res = await fetchSafeBuffer(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
        body: JSON.stringify({
          ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
          contents,
          generationConfig: {
            temperature: 0.3,
            ...(opts?.jsonMode ? { responseMimeType: "application/json" } : {}),
            ...(opts?.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}),
          },
        }),
        timeoutMs: purpose === "lookup" ? 35000 : 55000,
        maxBytes: 6 * 1024 * 1024,
        maxRedirects: 2,
        signal: opts?.signal,
        allowPrivateNetwork: allowPrivate,
        allowCustomPort: allowPrivate,
        requireHttps: Boolean(isHostedDeployment()),
        acceptContentType: (ct) => !ct || ct.includes("json") || ct.includes("text"),
      });
      const data = JSON.parse(res.buffer.toString("utf-8"));
      const rawParts = Array.isArray(data?.candidates?.[0]?.content?.parts)
        ? (data.candidates[0].content.parts as { text?: string; thought?: boolean }[])
        : [];
      const answerParts = rawParts.filter((p) => !p.thought);
      const text = (answerParts.length > 0 ? answerParts : rawParts)
        .map((p) => p.text || "")
        .join("");
      return { text, usedMock: false, engineUsed: `gemini:${cfg.model}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      const match = msg.match(/HTTP (\d{3})/);
      if (match) throw providerErrorFromStatus(Number(match[1]));
      if (err instanceof AIProviderError) throw err;
      throw new AIProviderError(err instanceof Error ? err.message : "Gemini 请求失败");
    }
  }

  const base = safeBase.toString().replace(/\/$/, "");
  const url = `${base}/chat/completions`;
  const runOpenAICompatible = async (useJsonFormat: boolean) => {
    const res = await fetchSafeBuffer(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.3,
        ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {}),
        ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
      }),
      timeoutMs: purpose === "lookup" ? 35000 : 55000,
      maxBytes: 8 * 1024 * 1024,
      maxRedirects: 2,
      signal: opts?.signal,
      allowPrivateNetwork: allowPrivate,
      allowCustomPort: allowPrivate,
      requireHttps: Boolean(isHostedDeployment()),
      acceptContentType: (ct) => !ct || ct.includes("json") || ct.includes("text") || ct.includes("event-stream"),
    });
    const rawText = res.buffer.toString("utf-8");
    const data = JSON.parse(rawText);
    const content = data?.choices?.[0]?.message?.content;
    const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((c: { text?: string }) => c?.text || "").join("") : "";
    return { text, usedMock: false, engineUsed: `openai-compatible:${cfg.model}` };
  };

  try {
    try {
      return await runOpenAICompatible(Boolean(opts?.jsonMode));
    } catch (innerErr) {
      const innerMsg = innerErr instanceof Error ? innerErr.message : "";
      if (opts?.jsonMode && /HTTP (?:400|422)/.test(innerMsg)) {
        return await runOpenAICompatible(false);
      }
      throw innerErr;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const match = msg.match(/HTTP (\d{3})/);
    if (match) throw providerErrorFromStatus(Number(match[1]));
    if (err instanceof AIProviderError) throw err;
    throw new AIProviderError(err instanceof Error ? err.message : "AI API 请求失败");
  }
}
