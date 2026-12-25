import fs from "fs";
import path from "path";
import type { AISettings, KnowledgeState } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "knowledge-db.json");
const SETTINGS_PATH = path.join(DATA_DIR, "local-settings.json");

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: "openai-compatible",
  apiKey: "",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
};

export interface LocalDataSummary {
  exists: boolean;
  documents: number;
  vocabCards: number;
  highlights: number;
  concepts: number;
  lookupHistory: number;
}

function createSeedState(): KnowledgeState {
  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  return {
    documents: [
      {
        id: "doc-harness-engineering",
        title: "Harness Engineering: Designing Reliable Environments for Coding Agents",
        subtitle: "OpenAI Engineering · Agent 工程化与可控脚手架",
        author: "OpenAI Engineering",
        sourceUrl: "https://openai.com/index/harness-engineering/",
        kind: "article",
        status: "reading",
        bookmarked: true,
        tags: ["AI Engineering", "Agents", "Harness"],
        summary:
          "当模型能力趋近瓶颈时，决定 Coding Agent 稳定性的关键不再是更长的 Prompt，而是围绕模型构建的 Harness（测试脚手架、可读的代码库约束与自动化反馈闭环）。",
        paragraphs: [
          "As foundation models grow more capable, the primary bottleneck in building production coding agents has shifted from raw reasoning intelligence to the harness that surrounds the model.",
          "A well-designed harness makes architectural invariants explicit and machine-verifiable, allowing an autonomous agent to iterate rapidly without silently drifting away from system constraints.",
          "Instead of relying on lengthy prose instructions that models often overlook under long-context pressure, engineering teams encode conventions directly into linters, type checks, and deterministic test suites.",
          "Agent legibility is equally critical: repositories structured with predictable entry points, concise module boundaries, and clear error diagnostics drastically reduce wasted exploration turns.",
          "Ultimately, every failure mode observed in production becomes an opportunity to tighten the feedback loop—turning one-off human interventions into permanent guardrails that compound over time.",
        ],
        createdAt: yesterday,
        updatedAt: now,
      },
      {
        id: "doc-context-engineering",
        title: "Effective Context Engineering for AI Agents",
        subtitle: "Anthropic Engineering · 上下文预算与信息密度管理",
        author: "Anthropic",
        sourceUrl: "https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents",
        kind: "article",
        status: "unread",
        bookmarked: false,
        tags: ["Context Engineering", "LLM", "Agents"],
        summary:
          "上下文窗口是有限的注意力资源。高效的 Agent 需要按需检索、结构化压缩历史对话，并把工具返回值控制在最小高信噪比集合内。",
        paragraphs: [
          "Context engineering is the natural progression of prompt engineering: it focuses on curating the optimal set of tokens available to an LLM at every step of an agentic loop.",
          "Because transformer attention degrades as context grows cluttered, stuffing every document into the prompt introduces noise and causes subtle regressions in instruction following.",
          "Rather than pre-loading sprawling reference files, modern agents rely on just-in-time retrieval—maintaining lightweight identifiers and fetching detailed snippets only when the task demands them.",
          "Compaction and structured note-taking allow long-running agents to preserve architectural invariants and critical decisions across multi-hour sessions without exhausting their context budget.",
        ],
        createdAt: yesterday,
        updatedAt: now,
      },
      {
        id: "doc-ai-chat-summary-1",
        title: "AI 对话总结：为什么个人知识库必须支持“原位回溯”",
        subtitle: "与 AI 讨论知识管理系统设计后的沉淀笔记",
        author: "与 AI 伴读总结",
        kind: "ai_note",
        status: "done",
        bookmarked: true,
        tags: ["PKM", "学习方法", "AI 总结"],
        summary:
          "孤立背单词容易遗忘，只有把单词卡和当时阅读的英文原句、段落位置强绑定，才能在复习时瞬间唤起情景记忆。",
        paragraphs: [
          "核心结论：传统的笔记软件（Obsidian / Notion）擅长归档，但缺乏沉浸式划词交互；而传统背词软件脱离了真实的技术阅读语境。",
          "解决方案：将每一条生词与长难句保存为带有 documentId、paragraphIndex 和字符偏移量（offset）的结构化锚点。当同一词汇出现在多篇 AI 工程文章中时，单词卡自动聚合所有语境原句，点击即可一键跳回原文高亮位置。",
          "下一步实践：每读完一篇英文技术文章，在右侧 AI 伴读栏用自己的话做一次费曼复述，再把核心概念沉淀进知识库。",
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
    highlights: [
      {
        id: "hl-1",
        documentId: "doc-harness-engineering",
        type: "word",
        selectedText: "invariants",
        lemma: "invariant",
        contextSentence:
          "A well-designed harness makes architectural invariants explicit and machine-verifiable, allowing an autonomous agent to iterate rapidly without silently drifting away from system constraints.",
        paragraphIndex: 1,
        startOffset: 44,
        endOffset: 54,
        translation: "不变量；系统必须始终满足的约束条件",
        userNote: "在软件架构和 Agent 工程里指不可破坏的硬规则",
        createdAt: yesterday,
      },
      {
        id: "hl-2",
        documentId: "doc-context-engineering",
        type: "word",
        selectedText: "invariants",
        lemma: "invariant",
        contextSentence:
          "Compaction and structured note-taking allow long-running agents to preserve architectural invariants and critical decisions across multi-hour sessions without exhausting their context budget.",
        paragraphIndex: 3,
        startOffset: 90,
        endOffset: 100,
        translation: "（架构）不变量 / 核心约束",
        userNote: "在 Anthropic 的文章里也出现了！跨文章高频工程词",
        createdAt: now,
      },
      {
        id: "hl-3",
        documentId: "doc-harness-engineering",
        type: "word",
        selectedText: "legibility",
        lemma: "legibility",
        contextSentence:
          "Agent legibility is equally critical: repositories structured with predictable entry points, concise module boundaries, and clear error diagnostics drastically reduce wasted exploration turns.",
        paragraphIndex: 3,
        startOffset: 6,
        endOffset: 16,
        translation: "可读性；清晰易辨认程度（这里指代码库对 Agent 的可理解度）",
        createdAt: yesterday,
      },
      {
        id: "hl-4",
        documentId: "doc-harness-engineering",
        type: "sentence",
        selectedText:
          "Instead of relying on lengthy prose instructions that models often overlook under long-context pressure, engineering teams encode conventions directly into linters, type checks, and deterministic test suites.",
        contextSentence:
          "Instead of relying on lengthy prose instructions that models often overlook under long-context pressure, engineering teams encode conventions directly into linters, type checks, and deterministic test suites.",
        paragraphIndex: 2,
        startOffset: 0,
        endOffset: 207,
        translation:
          "工程团队不再依赖模型在长上下文压力下经常忽略的冗长文字说明，而是将规范直接编码进代码检查工具（linter）、类型检查和确定性测试套件中。",
        grammarNote:
          "主干：engineering teams encode conventions into linters...；前半句 Instead of relying on... 为介词短语作状语，其中 that models often overlook under long-context pressure 是修饰 prose instructions 的定语从句。",
        createdAt: yesterday,
      },
    ],
    vocabCards: [
      {
        id: "vocab-invariant",
        word: "invariant",
        lemma: "invariant",
        phonetic: "/ɪnˈveə.ri.ənt/",
        pos: "n. / adj.",
        meaning: "不变量；在系统演进或状态变化中必须始终保持成立的约束规则",
        collocations: ["architectural invariants", "preserve invariants", "enforce an invariant"],
        personalNote: "OpenAI 和 Anthropic 的工程博客都高频使用这个词",
        bookmarked: true,
        status: "learning",
        srsStage: 1,
        nextReviewAt: yesterday,
        reviewCount: 1,
        createdAt: yesterday,
      },
      {
        id: "vocab-legibility",
        word: "legibility",
        lemma: "legibility",
        phonetic: "/ˌledʒ.əˈbɪl.ə.ti/",
        pos: "n.",
        meaning: "清晰度、可读性；在 Agent 工程中指代码结构对模型是否清晰易懂",
        collocations: ["agent legibility", "improve legibility"],
        bookmarked: false,
        status: "new",
        srsStage: 0,
        nextReviewAt: yesterday,
        reviewCount: 0,
        createdAt: yesterday,
      },
    ],
    concepts: [
      {
        id: "concept-1",
        documentId: "doc-harness-engineering",
        title: "Harness Engineering（脚手架工程）",
        englishTerm: "Harness Engineering",
        summary:
          "通过自动化测试、静态类型检查、Linter 与清晰反馈循环约束 Agent 行为，让可靠性来自系统环境而非祈祷模型不犯错。",
        example: "与其在 Prompt 里写“请不要破坏类型”，不如在工具链里强制执行 `tsc --noEmit` 并在失败时自动把报错回传给 Agent。",
        relatedWords: ["invariant", "legibility"],
        createdAt: yesterday,
      },
      {
        id: "concept-2",
        documentId: "doc-context-engineering",
        title: "Just-in-Time Retrieval（按需检索）",
        englishTerm: "Just-in-Time Retrieval",
        summary:
          "不把所有参考文档一次性塞进 Prompt，而是只保留轻量索引，在 Agent 真正需要某段信息时再动态读取。",
        example: "先提供目录与摘要，需要改某个模块时再去读对应源码。",
        relatedWords: ["invariant"],
        createdAt: now,
      },
    ],
    cornellNotes: [
      {
        id: "cn-1",
        documentId: "doc-harness-engineering",
        cues: [
          {
            question: "为什么仅靠写很长的 System Prompt 无法保证 Coding Agent 稳定？",
            answer: "在长上下文压力下模型容易遗忘纯文字规则，而 Linter、类型检查与确定性测试能提供机器可验证的即时反馈。",
          },
          {
            question: "什么是 Agent Legibility（Agent 可读性）？",
            answer: "代码库具备可预测的入口、清晰的模块边界和明确的报错信息，减少 Agent 盲目探索消耗的轮次。",
          },
        ],
        summary:
          "生产级 Coding Agent 的核心护城河是 Harness（约束环境与反馈闭环），把每次人工纠偏沉淀成永久自动化护栏。",
        retelling: "",
        updatedAt: now,
      },
    ],
    chatsByDoc: {
      "doc-harness-engineering": [
        {
          id: "msg-seed-1",
          role: "assistant",
          content:
            "你好！我已经读取了当前文章《Harness Engineering》。你可以直接选中左侧任意英文单词或长难句问我，也可以在这里和我讨论文章观点，聊完后点上方「一键提炼总结」沉淀到你的知识库。",
          createdAt: now,
        },
      ],
    },
    lookupHistory: [],
    readingProgress: {},
    customSkills: [],
    settings: {
      provider: "openai-compatible",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
    },
  };
}

export function readRawLocalState(): KnowledgeState | null {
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
      settings: parsed.settings || { ...DEFAULT_AI_SETTINGS },
    };
  } catch {
    return null;
  }
}

export function getLocalDataSummary(): LocalDataSummary {
  const raw = readRawLocalState();
  if (!raw) {
    return {
      exists: false,
      documents: 0,
      vocabCards: 0,
      highlights: 0,
      concepts: 0,
      lookupHistory: 0,
    };
  }
  return {
    exists: true,
    documents: raw.documents.length,
    vocabCards: raw.vocabCards.length,
    highlights: raw.highlights.length,
    concepts: raw.concepts.length,
    lookupHistory: raw.lookupHistory.length,
  };
}

export function readLocalSettings(): AISettings {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8")) as Partial<AISettings>;
      return { ...DEFAULT_AI_SETTINGS, ...parsed };
    }
  } catch {
    // ignore malformed local settings file
  }
  const rawLocal = readRawLocalState();
  if (rawLocal?.settings) {
    return { ...DEFAULT_AI_SETTINGS, ...rawLocal.settings };
  }
  return { ...DEFAULT_AI_SETTINGS };
}

export function writeLocalSettings(settings: AISettings): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${SETTINGS_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2), "utf-8");
    fs.renameSync(tmpPath, SETTINGS_PATH);
  } catch {
    // Gracefully ignore read-only filesystem errors (e.g., Vercel serverless)
  }
}

export function readState(): KnowledgeState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_PATH)) {
      const seed = createSeedState();
      try {
        fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), "utf-8");
      } catch {
        // Read-only FS fallback
      }
      return { ...seed, settings: readLocalSettings() };
    }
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
      settings: readLocalSettings(),
    };
  } catch {
    return createSeedState();
  }
}

export function writeState(state: KnowledgeState): void {
  if (state.settings) {
    writeLocalSettings(state.settings);
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), "utf-8");
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    // Gracefully ignore read-only filesystem errors in serverless environments
  }
}
