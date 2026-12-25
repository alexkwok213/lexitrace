import { runLocalCLI } from "./local-cli";
import type { AISettings, EngineMode } from "./types";

interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export type AICallPurpose = "lookup" | "chat";

export function resolveAIConfig(userSettings?: AISettings): AISettings {
  const envKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || "";
  const envProvider =
    process.env.AI_PROVIDER === "gemini" || (!process.env.OPENAI_API_KEY && !!process.env.GEMINI_API_KEY)
      ? "gemini"
      : "openai-compatible";

  return {
    provider: userSettings?.apiKey ? userSettings.provider : envProvider,
    apiKey: userSettings?.apiKey?.trim() || envKey.trim(),
    baseUrl:
      userSettings?.baseUrl?.trim() ||
      process.env.AI_BASE_URL ||
      (envProvider === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta"
        : "https://api.openai.com/v1"),
    model:
      userSettings?.model?.trim() ||
      process.env.AI_MODEL ||
      (envProvider === "gemini" ? "gemini-2.5-flash" : "gpt-4o-mini"),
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

export async function callLLM(
  messages: LLMMessage[],
  settings?: AISettings,
  purpose: AICallPurpose = "chat"
): Promise<{ text: string; usedMock: boolean; engineUsed: string }> {
  const cfg = resolveAIConfig(settings);
  const selectedEngine: EngineMode =
    purpose === "lookup" ? cfg.lookupEngine || "http-api" : cfg.chatEngine || "http-api";

  if (selectedEngine === "local-cli") {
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
    return { text: "", usedMock: true, engineUsed: "mock" };
  }

  if (cfg.provider === "gemini") {
    const base = cfg.baseUrl.replace(/\/$/, "");
    const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const systemMsg = messages.find((m) => m.role === "system")?.content;
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
        contents,
        generationConfig: { temperature: 0.3 },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API 错误 (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return { text, usedMock: false, engineUsed: `gemini:${cfg.model}` };
  }

  // OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, OneAPI, etc.)
  const base = cfg.baseUrl.replace(/\/$/, "");
  const url = `${base}/chat/completions`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature: 0.3,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`AI API 错误 (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  return { text, usedMock: false, engineUsed: `openai-compatible:${cfg.model}` };
}
