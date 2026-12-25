import { NextResponse } from "next/server";
import { callLLM } from "@/lib/ai-client";
import type { AISettings, ChatMessage } from "@/lib/types";

function extractJsonObject(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function normalizeLemma(word: string): string {
  const w = word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) return w.slice(0, -1);
  return w || word.trim().toLowerCase();
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action, settings } = body as { action: string; settings?: AISettings };

    if (action === "lookup") {
      const { selectedText, contextSentence, mode } = body as {
        selectedText: string;
        contextSentence: string;
        mode: "word" | "sentence";
      };

      const systemPrompt =
        mode === "word"
          ? `你是专注 AI 与英语精读的语言助教。请根据给定的英文原句语境，深入浅出地解析用户点选的英文单词/术语，并判断它在当前句子里是否构成常用短语/固定搭配（例如 run an experiment, in a second, feedback loop 等）。
必须严格输出 JSON（不要 markdown 代码块），字段如下：
{
  "lemma": "词典原形（小写）",
  "phonetic": "国际音标",
  "pos": "词性，如 n. / v. / adj.",
  "translation": "贴合当前原句语境的精准中文释义",
  "grammarNote": "结合当前原句的深度语境解析（2-3句，去行话、点出在这个句子里为什么用这个词、它传达的微妙语气或工程含义，必要时用一个简短类比说明）",
  "phrase": "若该词在原句中属于常用短语/搭配则填写该短语，否则填 null",
  "phraseMeaning": "若存在短语则填写该短语的中文意思，否则填 null",
  "synonyms": ["常见近义词1", "近义词2"],
  "collocations": ["常见工程/学术搭配1", "搭配2"]
}`
          : `你是专注 AI 与英语精读的语言助教。请将用户划选的英文长难句翻译成自然流畅的中文，并做清晰的句法主干拆解与大白话含义解释。
必须严格输出 JSON（不要 markdown 代码块），字段如下：
{
  "translation": "自然准确的中文翻译",
  "grammarNote": "1）大白话直意；2）主干结构 + 从句/修饰成分拆解；3）关键词与可借鉴表达点拨（清晰易读）"
}`;

      const userPrompt = `选中内容：${selectedText}\n所在原句：${contextSentence}`;
      const { text, usedMock, engineUsed } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        settings,
        "lookup"
      );

      if (usedMock) {
        if (mode === "word") {
          return NextResponse.json({
            usedMock: true,
            lemma: normalizeLemma(selectedText),
            phonetic: "/demo/",
            pos: "term",
            translation: `「${selectedText}」的语境释义（演示模式：点击左下角「AI 设置」填入 API Key 即可启用实时大模型精准翻译）`,
            grammarNote: `出现在原句：“${contextSentence.slice(0, 90)}${contextSentence.length > 90 ? "..." : ""}”`,
            phrase: null,
            phraseMeaning: null,
            synonyms: [],
            collocations: [`${selectedText} in context`, `key ${selectedText}`],
          });
        }
        return NextResponse.json({
          usedMock: true,
          translation: `【演示译文】该句已捕获（共 ${selectedText.split(/\s+/).length} 词）。配置 AI API Key 后可实时输出精准译文与长难句语法树拆解。`,
          grammarNote:
            "【演示句法拆解】建议先找主句主谓宾，再区分状语从句与定语从句。你可以直接点「存为长难句」，后续随时修改笔记并一键跳回原文。",
        });
      }

      const parsed = extractJsonObject(text);
      if (parsed) {
        return NextResponse.json({ usedMock: false, engineUsed, ...parsed });
      }
      return NextResponse.json({
        usedMock: false,
        engineUsed,
        lemma: normalizeLemma(selectedText),
        translation: text.trim(),
        grammarNote: "",
        collocations: [],
      });
    }

    if (action === "explain") {
      const { selectedText, contextSentence, docTitle } = body as {
        selectedText: string;
        contextSentence: string;
        docTitle?: string;
      };

      const systemPrompt = `请你用通俗易懂的语言，结合所在英文原句的语境，深度解释用户选中的词、短语或句子。
必须包含以下 3 个维度（使用简洁的 Markdown 分点，中文为主，保留关键英文术语，控制在 220 字左右）：
- **大白话解释（De-jargonize）**：剥离生硬词典腔和专业行话，讲清它在当前原句里真正想表达什么；
- **类比或例子（Analogy）**：用一个贴近生活或常见工作的具体类比/例子说明；
- **使用场景（Context）**：简述这个词/表达平时多用于什么语境，以及它和近义表达的微妙差别。`;

      const userPrompt = `${docTitle ? `文章：《${docTitle}》\n` : ""}选中内容：${selectedText}\n所在原句：${contextSentence}`;
      const { text, usedMock, engineUsed } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        settings,
        "lookup"
      );

      if (usedMock) {
        return NextResponse.json({
          usedMock: true,
          explanation: `- **大白话解释**：在当前原句中，“${selectedText}”用于传达核心限定或动作含义。\n- **类比**：可以结合句子上下文“${contextSentence.slice(0, 80)}...”理解。\n- **使用场景**：配置真实 AI 引擎后，将为你生成去行话、带生活类比的深度语境解释。`,
        });
      }

      return NextResponse.json({ usedMock: false, engineUsed, explanation: text.trim() });
    }

    if (action === "chat") {
      const { docTitle, docContent, messages, quote } = body as {
        docTitle: string;
        docContent: string;
        messages: ChatMessage[];
        quote?: string;
      };

      const systemPrompt = `你是「LexiTrace · 词迹」的 AI 精读伴读助手。
用户正在阅读文档：《${docTitle}》。
以下是文档正文供你参考（回答要紧密结合文档内容，中文为主，专业术语保留英文，条理清晰简洁）：
---
${docContent.slice(0, 9000)}
---`;

      const llmMessages = [
        { role: "system" as const, content: systemPrompt },
        ...messages.slice(-10).map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.quote ? `【引用原文】${m.quote}\n\n${m.content}` : m.content,
        })),
      ];

      const { text, usedMock, engineUsed } = await callLLM(llmMessages, settings, "chat");
      if (usedMock) {
        const lastUser = messages[messages.length - 1]?.content || "";
        return NextResponse.json({
          usedMock: true,
          reply: `（演示模式：尚未配置 AI API Key 或本地 CLI）\n\n我已收到你针对《${docTitle}》的提问：“${lastUser}”${quote ? `\n> 引用：${quote.slice(0, 120)}` : ""}\n\n你可以在左下角 **「AI 设置与导出」** 切换到 **本地 CLI（Claude Code / Codex / Gemini / Antigravity）** 复用订阅额度，或填入 HTTP API Key。`,
        });
      }

      return NextResponse.json({ usedMock: false, engineUsed, reply: text.trim() });
    }

    if (action === "summarize") {
      const { docTitle, docContent, messages } = body as {
        docTitle: string;
        docContent: string;
        messages: ChatMessage[];
      };

      const chatText = messages
        .map((m) => `${m.role === "user" ? "我" : "AI"}: ${m.content}`)
        .join("\n");

      const systemPrompt = `请根据用户正在阅读的文章和伴读对话，提炼出高质量的知识库沉淀内容。
严格输出 JSON（不要 markdown 代码块）：
{
  "summary": "2-3句精炼核心总结",
  "noteTitle": "沉淀到知识库的笔记标题",
  "noteParagraphs": ["要点段落1", "要点段落2", "要点段落3"],
  "cues": [
    {"question": "康奈尔自测问题1", "answer": "简洁答案1"},
    {"question": "康奈尔自测问题2", "answer": "简洁答案2"}
  ],
  "concept": {
    "title": "最值得沉淀的一个核心概念（中英）",
    "englishTerm": "English Term",
    "summary": "概念解释",
    "example": "工程或生活示例"
  }
}`;

      const { text, usedMock } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `文章标题：${docTitle}\n正文节选：${docContent.slice(0, 4500)}\n\n伴读对话：\n${chatText.slice(0, 3500)}`,
          },
        ],
        settings,
        "chat"
      );

      if (usedMock) {
        return NextResponse.json({
          usedMock: true,
          summary: `围绕《${docTitle}》梳理了核心论点与关键英文表达，已整理为可回溯的伴读笔记。`,
          noteTitle: `AI 伴读总结：${docTitle.slice(0, 36)}`,
          noteParagraphs: [
            `阅读资料：《${docTitle}》`,
            chatText
              ? `本次伴读讨论焦点：${messages.filter((m) => m.role === "user").map((m) => m.content).join("；") || "全文核心脉络梳理"}`
              : "已提取文章核心观点，建议结合单词本中的原位语境进行 1/3/7 天复习。",
            "提示：配置真实大模型 API Key 后，此处将自动生成深度结构化总结、康奈尔问答线索和核心概念卡片。",
          ],
          cues: [
            {
              question: `《${docTitle.slice(0, 24)}》最核心的工程观点是什么？`,
              answer: "把关键约束与知识沉淀成可验证、可复用的结构化系统，而非依赖一次性记忆。",
            },
          ],
          concept: {
            title: `${docTitle.slice(0, 20)} 核心洞见`,
            englishTerm: "Core Takeaway",
            summary: `来自《${docTitle}》伴读对话沉淀的关键概念。`,
            example: "结合自身工作场景做一次费曼复述。",
          },
        });
      }

      const parsed = extractJsonObject(text);
      if (!parsed) {
        return NextResponse.json({ error: "AI 返回格式解析失败，请重试" }, { status: 500 });
      }
      return NextResponse.json({ usedMock: false, ...parsed });
    }

    if (action === "generate-guide") {
      const { docTitle, paragraphs } = body as {
        docTitle: string;
        paragraphs: string[];
      };
      const numbered = paragraphs
        .slice(0, 20)
        .map((p, idx) => `[${idx}] ${p}`)
        .join("\n\n");

      const systemPrompt = `你是顶级英文精读专栏主编（类似流利说阅读/扇贝阅读精讲）。
请为给定的英文文章生成结构化的双语精读讲解，严格输出 JSON（不要 markdown 代码块）：
{
  "zhTitle": "地道信达雅的中文标题",
  "intro": "今日导读：100-180字引人入胜的背景介绍，讲清这篇文章为什么值得读、核心看点是什么",
  "questions": [
    {"question": "带着问题读 1", "hint": "简短思考提示与参考回答"},
    {"question": "带着问题读 2", "hint": "简短思考提示与参考回答"}
  ],
  "paragraphTranslations": {
    "0": "第0段自然流畅的中文译文",
    "1": "第1段自然流畅的中文译文"
  }
}`;

      const { text, usedMock } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: `英文标题：${docTitle}\n\n正文前20段：\n${numbered}` },
        ],
        settings,
        "chat"
      );

      if (usedMock) {
        const mockTranslations: Record<string, string> = {};
        paragraphs.slice(0, 12).forEach((p, idx) => {
          if (!p.startsWith("#") && !p.startsWith("[代码块]")) {
            mockTranslations[String(idx)] =
              `【演示双语译文 · 第 ${idx + 1} 段】配置左下角「AI 设置」填入 Gemini / OpenAI / DeepSeek API Key 后，点击「AI 生成双语讲解」即可自动翻译全篇每一段，并生成导读与思考题。`;
          }
        });
        return NextResponse.json({
          usedMock: true,
          zhTitle: `精读讲解：${docTitle}`,
          intro: `本文围绕「${docTitle}」展开深入剖析。配置真实大模型 API Key 后，这里会自动生成杂志级的「今日导读」、带着问题听讲解，以及逐段信达雅中文译文。`,
          questions: [
            {
              question: "作者在这篇文章中指出的最核心瓶颈或转折点是什么？",
              hint: "结合文章开头提出的约束条件与后续工程实践对照思考。",
            },
            {
              question: "文章里有哪些工程方法可以直接迁移到你的日常 AI 开发或学习流中？",
              hint: "试着在读完后用自己的话在「康奈尔笔记」里复述一遍。",
            },
          ],
          paragraphTranslations: mockTranslations,
        });
      }

      const parsed = extractJsonObject(text);
      if (!parsed) {
        return NextResponse.json({ error: "双语讲解解析失败，请重试" }, { status: 500 });
      }
      return NextResponse.json({ usedMock: false, ...parsed });
    }

    if (action === "retell-feedback") {
      const { docTitle, docSummary, retelling } = body as {
        docTitle: string;
        docSummary: string;
        retelling: string;
      };
      const { text, usedMock } = await callLLM(
        [
          { role: "system", content: "你是费曼学习法教练。请针对用户对文章的复述，给出：1) 说得准确的地方；2) 遗漏或可以更精准的点；3) 一句地道英文表达建议。控制在 200 字以内。" },
          {
            role: "user",
            content: `文章：《${docTitle}》\n参考核心摘要：${docSummary}\n\n我的复述：${retelling}`,
          },
        ],
        settings,
        "chat"
      );
      if (usedMock) {
        return NextResponse.json({
          usedMock: true,
          feedback:
            "（演示点评）你已经抓住了主题脉络！建议补充一个具体的工程案例，并试着把文章里收藏的 1-2 个英文关键词嵌进你的复述中。配置 API Key 后可获得针对原文的逐点 AI 费曼点评。",
        });
      }
      return NextResponse.json({ usedMock: false, feedback: text.trim() });
    }

    return NextResponse.json({ error: "Unknown AI action" }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "AI 请求失败" },
      { status: 500 }
    );
  }
}
