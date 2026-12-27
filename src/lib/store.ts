import fs from "fs";
import path from "path";
import type { AISettings, KnowledgeState } from "./types";
import { createStarterDocuments } from "./starter-library";

import { isHostedDeployment } from "@/lib/deployment";
const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "knowledge-db.json");
const SETTINGS_PATH = path.join(DATA_DIR, "local-settings.json");

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: "openai-compatible",
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  lookupEngine: "http-api",
  chatEngine: "http-api",
  cliTool: "claude",
};

export interface LocalDataSummary {
  exists: boolean;
  documents: number;
  vocabCards: number;
  highlights: number;
  concepts: number;
  lookupHistory: number;
}

export const EMPTY_LOCAL_SUMMARY: LocalDataSummary = {
  exists: false,
  documents: 0,
  vocabCards: 0,
  highlights: 0,
  concepts: 0,
  lookupHistory: 0,
};

export function createSeedState(): KnowledgeState {
  const now = new Date().toISOString();
  return {
    documents: createStarterDocuments(now),
    highlights: [],
    vocabCards: [],
    concepts: [],
    cornellNotes: [],
    chatsByDoc: {},
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: { ...DEFAULT_AI_SETTINGS },
  };
}

export const buildInitialKnowledgeState = createSeedState;

function stripSettingsSecret(settings?: Partial<AISettings> | null): AISettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    provider: settings?.provider || DEFAULT_AI_SETTINGS.provider,
    baseUrl: settings?.baseUrl || DEFAULT_AI_SETTINGS.baseUrl,
    model: settings?.model || DEFAULT_AI_SETTINGS.model,
    lookupEngine: settings?.lookupEngine || DEFAULT_AI_SETTINGS.lookupEngine,
    chatEngine: settings?.chatEngine || DEFAULT_AI_SETTINGS.chatEngine,
    apiKey: "",
  };
}

function sanitizeStateForDisk(state: KnowledgeState): KnowledgeState {
  return {
    ...state,
    settings: stripSettingsSecret(state.settings),
  };
}

function atomicWriteJson(filePath: string, data: unknown): void {
  if (isHostedDeployment()) {
    throw new Error("托管环境不支持服务器本地文件持久化");
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

export function readRawLocalState(): KnowledgeState | null {
  if (isHostedDeployment()) return null;
  try {
    if (!fs.existsSync(DB_PATH)) return null;
    const raw = fs.readFileSync(DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<KnowledgeState>;
    return {
      documents: parsed.documents || [],
      highlights: parsed.highlights || [],
      vocabCards: parsed.vocabCards || [],
      concepts: parsed.concepts || [],
      cornellNotes: parsed.cornellNotes || [],
      chatsByDoc: parsed.chatsByDoc || {},
      lookupHistory: parsed.lookupHistory || [],
      readingProgress: parsed.readingProgress || {},
      customSkills: parsed.customSkills || [],
      settings: stripSettingsSecret(parsed.settings),
    };
  } catch {
    return null;
  }
}

export function getLocalDataSummary(): LocalDataSummary {
  if (isHostedDeployment()) return { ...EMPTY_LOCAL_SUMMARY };
  const raw = readRawLocalState();
  if (!raw) return { ...EMPTY_LOCAL_SUMMARY };
  return {
    exists: true,
    documents: raw.documents.length,
    vocabCards: raw.vocabCards.length,
    highlights: raw.highlights.length,
    concepts: raw.concepts.length,
    lookupHistory: raw.lookupHistory.length,
  };
}

/**
 * Non-secret fallback settings only. API keys are device-local (browser localStorage)
 * and are never read from or written to server-side files/env into client state.
 */
export function readLocalSettings(): AISettings {
  if (isHostedDeployment()) return { ...DEFAULT_AI_SETTINGS };
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8")) as Partial<AISettings>;
      return stripSettingsSecret(parsed);
    }
  } catch {
    // ignore malformed non-secret settings file
  }
  return { ...DEFAULT_AI_SETTINGS };
}

export function writeLocalSettings(settings: AISettings): void {
  if (isHostedDeployment()) return;
  try {
    atomicWriteJson(SETTINGS_PATH, stripSettingsSecret(settings));
  } catch {
    // Non-critical non-secret settings cache; never throw for keyless metadata.
  }
}

export function readState(): KnowledgeState {
  const raw = readRawLocalState();
  if (!raw) {
    const seed = createSeedState();
    try {
      atomicWriteJson(DB_PATH, sanitizeStateForDisk(seed));
    } catch {
      // Local read fallback returns clean seed without mutating serverless disk.
    }
    return seed;
  }
  return {
    ...raw,
    customSkills: raw.customSkills || [],
    settings: readLocalSettings(),
  };
}

/**
 * Atomic local JSON write. Throws on failure so callers never report a fake save.
 */
export function writeState(state: KnowledgeState): void {
  atomicWriteJson(DB_PATH, sanitizeStateForDisk(state));
}
