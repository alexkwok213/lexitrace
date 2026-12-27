import { execFileSync, spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import type { LocalCLITool } from "./types";

import { isHostedDeployment } from "@/lib/deployment";
export interface DetectedCLI {
  tool: Exclude<LocalCLITool, "custom">;
  label: string;
  binary: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  installHint: string;
}

const CLI_DEFS: {
  tool: Exclude<LocalCLITool, "custom">;
  label: string;
  binary: string;
  installHint: string;
}[] = [
  {
    tool: "claude",
    label: "Claude Code CLI",
    binary: "claude",
    installHint: "npm i -g @anthropic-ai/claude-code",
  },
  {
    tool: "codex",
    label: "OpenAI Codex CLI",
    binary: "codex",
    installHint: "npm i -g @openai/codex",
  },
  {
    tool: "gemini",
    label: "Google Gemini CLI",
    binary: "gemini",
    installHint: "npm i -g @google/gemini-cli",
  },
  {
    tool: "agy",
    label: "Antigravity CLI (agy)",
    binary: "agy",
    installHint: "https://antigravity.google/docs/cli/reference",
  },
];

export function getExpandedPathEnv(): string {
  const home = os.homedir();
  const extraDirs = [
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".bun", "bin"),
    path.dirname(process.execPath),
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin",
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const current = (process.env.PATH || "").split(":").filter(Boolean);
  return Array.from(new Set([...extraDirs, ...current])).join(":");
}

export function resolveBinaryPath(binary: string): string | null {
  const trimmed = binary.trim();
  if (!trimmed) return null;

  if (trimmed.includes("/")) {
    return fs.existsSync(trimmed) ? trimmed : null;
  }

  const dirs = getExpandedPathEnv().split(":");
  for (const dir of dirs) {
    const candidate = path.join(dir, trimmed);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore permission errors
    }
  }
  return null;
}

export function detectInstalledCLIs(): DetectedCLI[] {
  if (isHostedDeployment() || process.env.LEXITRACE_DISABLE_LOCAL_CLI === "1") {
    return [];
  }
  const env = { ...process.env, PATH: getExpandedPathEnv() };
  return CLI_DEFS.map((def) => {
    const resolvedPath = resolveBinaryPath(def.binary);
    let version: string | null = null;
    if (resolvedPath) {
      try {
        const out = execFileSync(resolvedPath, ["--version"], {
          env,
          timeout: 3000,
          encoding: "utf-8",
          stdio: ["ignore", "pipe", "ignore"],
        });
        version = out.trim().split("\n")[0]?.slice(0, 48) || null;
      } catch {
        version = null;
      }
    }
    return {
      tool: def.tool,
      label: def.label,
      binary: def.binary,
      installed: Boolean(resolvedPath),
      resolvedPath,
      version,
      installHint: def.installHint,
    };
  });
}

export interface RunLocalCLIOptions {
  tool: LocalCLITool;
  customCommand?: string;
  model?: string;
  allowWorkspaceRead?: boolean;
  workspaceDir?: string;
  prompt: string;
  timeoutMs?: number;
}

function detectMacSystemProxy(): string | null {
  if (process.platform !== "darwin") return null;
  if (process.env.HTTPS_PROXY || process.env.https_proxy) {
    return process.env.HTTPS_PROXY || process.env.https_proxy || null;
  }
  try {
    const out = execFileSync("scutil", ["--proxy"], {
      timeout: 1500,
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

export async function runLocalCLI(opts: RunLocalCLIOptions): Promise<string> {
  if (isHostedDeployment() || process.env.LEXITRACE_DISABLE_LOCAL_CLI === "1") {
    throw new Error("本地 CLI 仅在本地运行版可用，网页版请使用 HTTP API。");
  }
  const timeoutMs = opts.timeoutMs ?? 90000;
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
  // Prevent nested-session guards if parent environment sets them
  delete env.CLAUDECODE;

  let cmd = "";
  let args: string[] = [];
  let stdinPayload: string | null = opts.prompt;
  let codexOutFile: string | null = null;

  if (opts.tool === "claude") {
    cmd = resolveBinaryPath(opts.customCommand || "claude") || "";
    if (!cmd) throw new Error("未找到本机 claude 命令，请先安装 Claude Code CLI 或填写路径");
    args = ["-p", "--output-format", "text", "--no-session-persistence"];
    if (opts.model?.trim()) {
      args.push("--model", opts.model.trim());
    }
    if (opts.allowWorkspaceRead && opts.workspaceDir && fs.existsSync(opts.workspaceDir)) {
      args.push("--add-dir", opts.workspaceDir, "--allowedTools", "Read,Glob,Grep");
    } else {
      args.push("--tools", "");
    }
  } else if (opts.tool === "codex") {
    cmd = resolveBinaryPath(opts.customCommand || "codex") || "";
    if (!cmd) throw new Error("未找到本机 codex 命令，请先安装 OpenAI Codex CLI (npm i -g @openai/codex)");
    codexOutFile = path.join(os.tmpdir(), `dahuan-codex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.txt`);
    args = [
      "exec",
      "--skip-git-repo-check",
      "--config",
      'approval_policy="never"',
      "-o",
      codexOutFile,
    ];
    if (opts.model?.trim()) {
      args.push("-m", opts.model.trim());
    }
    args.push("-");
  } else if (opts.tool === "gemini") {
    cmd = resolveBinaryPath(opts.customCommand || "gemini") || "";
    if (!cmd) throw new Error("未找到本机 gemini 命令，请先安装 Gemini CLI (npm i -g @google/gemini-cli)");
    args = ["--skip-trust"];
    if (opts.model?.trim()) {
      args.push("-m", opts.model.trim());
    }
    args.push("-p", "请严格遵循上述输入内容的要求直接作答。");
  } else if (opts.tool === "agy") {
    cmd = resolveBinaryPath(opts.customCommand || "agy") || "";
    if (!cmd) throw new Error("未找到本机 agy 命令，请先运行 curl -fsSL https://antigravity.google/cli/install.sh | bash 安装");
    args = ["--output-format", "text", "--disable-slash-commands", "--effort", "low"];
    if (opts.model?.trim()) {
      args.push("--model", opts.model.trim());
    }
    if (opts.allowWorkspaceRead && opts.workspaceDir && fs.existsSync(opts.workspaceDir)) {
      args.push("--add-dir", opts.workspaceDir);
    }
    args.push("--print", opts.prompt);
    stdinPayload = null;
  } else {
    const raw = (opts.customCommand || "").trim();
    if (!raw) throw new Error("请填写自定义本地 CLI 命令");
    const parts = raw.split(/\s+/);
    cmd = resolveBinaryPath(parts[0]) || parts[0];
    args = parts.slice(1);
  }

  const cwd =
    opts.allowWorkspaceRead && opts.workspaceDir && fs.existsSync(opts.workspaceDir)
      ? opts.workspaceDir
      : process.cwd();

  return new Promise<string>((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill("SIGTERM");
      reject(new Error(`本地 CLI (${opts.tool}) 响应超时 (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });

    child.on("error", (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(new Error(`启动本地 CLI 失败：${err.message}`));
    });

    child.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);

      let fileReply = "";
      if (codexOutFile && fs.existsSync(codexOutFile)) {
        try {
          fileReply = fs.readFileSync(codexOutFile, "utf-8").trim();
          fs.unlinkSync(codexOutFile);
        } catch {
          // ignore cleanup failure
        }
      }

      const cleanedOut = fileReply || stdout.trim();
      const cleanedErr = stderr.trim();
      if (code !== 0) {
        const detail = (cleanedErr || cleanedOut || "无输出").slice(0, 260);
        reject(new Error(`本地 CLI (${opts.tool}) 返回错误 (exit ${code})：${detail}`));
        return;
      }
      resolve(cleanedOut || cleanedErr);
    });

    if (stdinPayload !== null) {
      child.stdin.write(stdinPayload, "utf-8");
    }
    child.stdin.end();
  });
}
