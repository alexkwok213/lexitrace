import { sanitizeContextualPhrase } from "@/lib/vocab-kind";
import { sanitizeGuideAnnotations } from "@/lib/guide-annotations";
import { extractJsonObject } from "@/lib/json-extract";
import { NextResponse } from "next/server";
import { AIConfigError, AIProviderError, callLLM } from "@/lib/ai-client";
import { isNonTextParagraph } from "@/lib/media-blocks";
import { checkRateLimit, clientIpFromRequest } from "@/lib/rate-limit";
import { hasJsonContentType, isLocalCliAllowed, isSameOriginRequest } from "@/lib/security";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import type { AISettings, ChatMessage } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function normalizeLemma(word: string): string {
  const w = word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 4) return w.slice(0, -1);
  return w || word.trim().toLowerCase();
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "拒绝跨站请求" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "请使用 application/json" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 512 * 1024) {
    return NextResponse.json({ error: "请求体过大（上限 512KB）" }, { status: 413 });
  }

  try {
    const allowLocalCli = isLocalCliAllowed(request);
    let userId: string | null = null;
    if (isSupabaseConfigured()) {
      const { user } = await getAuthenticatedUser(request).catch(() => ({ user: null }));
      userId = user?.id ?? null;
    }
    const isSignedIn = Boolean(userId);

    const rl = checkRateLimit(
      userId ? `ai:user:${userId}` : `ai:ip:${clientIpFromRequest(request)}`,
      { limit: 60, windowMs: 5 * 60 * 1000 }
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `AI 请求过于频繁，请 ${rl.retryAfterSec} 秒后再试。` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const body = await request.json();
    const action = String(body?.action || "");
    const settings = (body?.settings || undefined) as AISettings | undefined;

    const callOpts = {
      allowLocalCli,
      allowServerEnvKey: allowLocalCli || isSignedIn,
      signal: request.signal,
    };

    if (action === "lookup") {
      const selectedText = String(body?.selectedText || "").trim().slice(0, 3000);
      const contextSentence = String(body?.contextSentence || "").trim().slice(0, 6000);
      const mode = body?.mode === "sentence" ? "sentence" : "word";
      if (!selectedText) {
        return NextResponse.json({ error: "缺少要查询的内容" }, { status: 400 });
      }

      const systemPrompt =
        mode === "word"
          ? `你是英语精读词典助手。根据英文原句给出选中文本（单词或短语）的准确解释。严格输出 JSON，不要代码块：
{
  "lemma": "词典原形（小写）",
  "phonetic": "国际音标，带斜杠",
  "pos": "词性缩写，如 n. / v. / adj.",
  "translation": "贴合当前语境的中文释义（简明）",
  "grammarNote": "用 1-2 句平实中文说明它在句中的作用、语气或常见搭配，不要空泛修辞",
  "phrase": "仅当选中词与原句相邻词构成真实出现的固定搭配或短语时，原样摘录原句中的该连续短语（2-6词）；严禁联想或编造原句中未出现的词组；无则填 null",
  "phraseMeaning": "该原句短语的中文含义；若 phrase 为 null 则填 null",
  "synonyms": ["最多3个近义词"],
  "collocations": ["最多4个常见搭配"]
}`
          : `你是英语精读语法助手。翻译选中的英文句子并解析结构。严格输出 JSON，不要代码块：
{
  "translation": "准确自然的中文译文",
  "grammarNote": "简洁分行说明：主干成分、关键从句或修饰关系、值得注意的用法，避免冗长术语堆砌"
}`;

      const { text } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: `选中内容：${selectedText}\n所在原句：${contextSentence}` },
        ],
        settings,
        "lookup",
        callOpts
      );

      const parsed = extractJsonObject(text);
      if (parsed) {
        if (mode === "word") {
          const rawPhrase = typeof parsed.phrase === "string" ? parsed.phrase.trim() : "";
          const validPhrase = sanitizeContextualPhrase(rawPhrase, contextSentence, selectedText);
          const baseCollocations = Array.isArray(parsed.collocations)
            ? parsed.collocations.filter((c): c is string => typeof c === "string" && Boolean(c.trim()))
            : [];
          const mergedCollocations =
            rawPhrase &&
            !validPhrase &&
            rawPhrase.includes(" ") &&
            !baseCollocations.some((c) => c.toLowerCase() === rawPhrase.toLowerCase())
              ? [rawPhrase, ...baseCollocations].slice(0, 4)
              : baseCollocations;
          return NextResponse.json({
            usedMock: false,
            ...parsed,
            phrase: validPhrase,
            phraseMeaning: validPhrase ? parsed.phraseMeaning ?? null : null,
            collocations: mergedCollocations,
          });
        }
        return NextResponse.json({ usedMock: false, ...parsed });
      }
      return NextResponse.json({
        usedMock: false,
        lemma: mode === "word" ? normalizeLemma(selectedText) : undefined,
        translation: text.trim(),
        grammarNote: "",
        collocations: [],
      });
    }

    if (action === "explain") {
      const selectedText = String(body?.selectedText || "").trim().slice(0, 3000);
      const contextSentence = String(body?.contextSentence || "").trim().slice(0, 6000);
      const contextParagraph = String(body?.contextParagraph || "").trim().slice(0, 6000);
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      if (!selectedText) {
        return NextResponse.json({ error: "缺少要解释的内容" }, { status: 400 });
      }

      const systemPrompt = `You are an exceptional English-to-English reading tutor. Explain the selected English word, phrase, or sentence in depth based on its exact context. Write in clear, natural, everyday English — warm, vivid, and concrete, never academic or dictionary-stiff.

Use this exact Markdown structure (no greetings or filler):

**In This Context**
Explain clearly what "${selectedText}" means in the given sentence and why the author chose it here (mention tone, nuance, or contrast with the surrounding paragraph if helpful).

**A Simple Way to Understand "${selectedText}"**
Give 1–2 short, vivid everyday analogies (like comparing a digital "flag" to a bright yellow post-it note or a red clip on an important bill) so a learner instantly *feels* the core mental image.

**Common Ways It's Used**
- **Scenario 1**: One concise plain-English explanation with a natural mini-example.
- **Scenario 2**: ...
- **Scenario 3** (add a 4th only if genuinely distinct and useful): ...

**中文锚点**
One short sentence capturing the core image and meaning in Chinese for quick recall.`;

      const userLines = [
        docTitle ? `Article: ${docTitle}` : "",
        `Selected: ${selectedText}`,
        `Sentence: ${contextSentence}`,
        contextParagraph && contextParagraph !== contextSentence
          ? `Surrounding Paragraph: ${contextParagraph}`
          : "",
      ].filter(Boolean);

      const { text } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userLines.join("\n") },
        ],
        settings,
        "lookup",
        callOpts
      );
      return NextResponse.json({ usedMock: false, explanation: text.trim() });
    }

    if (action === "chat") {
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      const docContent = String(body?.docContent || "").slice(0, 10000);
      const messages = Array.isArray(body?.messages) ? (body.messages as ChatMessage[]).slice(-12) : [];
      const quote = typeof body?.quote === "string" ? body.quote.slice(0, 2000) : undefined;

      const systemPrompt = `你是英文阅读伴读助手。用户正在阅读《${docTitle}》。
请基于原文作答，中文为主，专业术语保留英文。回答直接、具体、有条理，不要奉承或开场寒暄；不确定或原文没有的信息请明确说明。
原文节选：
${docContent}`;

      const llmMessages = [
        { role: "system" as const, content: systemPrompt },
        ...messages.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.quote ? `【引用原文】${m.quote}\n\n${m.content}` : m.content,
        })),
      ];
      if (quote && messages[messages.length - 1]?.role === "user") {
        llmMessages[llmMessages.length - 1] = {
          role: "user",
          content: `【引用原文】${quote}\n\n${messages[messages.length - 1].content}`,
        };
      }

      const { text, engineUsed } = await callLLM(llmMessages, settings, "chat", callOpts);
      return NextResponse.json({ usedMock: false, engineUsed, reply: text.trim() });
    }

    if (action === "summarize") {
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      const docContent = String(body?.docContent || "").slice(0, 6000);
      const messages = Array.isArray(body?.messages) ? (body.messages as ChatMessage[]).slice(-16) : [];
      const chatText = messages
        .map((m) => `${m.role === "user" ? "读者" : "伴读"}：${m.content}`)
        .join("\n");

      const systemPrompt = `请根据英文文章和必要的阅读讨论整理阅读笔记。严格输出 JSON，不要代码块，标题和要点朴素直接，不用“AI总结”字样：
{
  "summary": "2-3句准确概括文章核心论点",
  "noteTitle": "阅读笔记：文章短标题",
  "noteParagraphs": ["3-5条具体要点，每条一段，保留关键英文术语"],
  "cues": [{"question": "能检验是否读懂的问题", "answer": "基于原文的简明答案"}],
  "concept": {"title": "文中最核心的一个概念", "englishTerm": "对应英文术语", "summary": "一句话解释", "example": "原文中的具体例子"}
}
cues 给 2-3 条；concept 仅当文中确有核心概念时给出，否则填 null。`;

      const { text } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `文章标题：${docTitle}\n正文节选：${docContent}\n\n讨论记录：\n${chatText.slice(0, 4000)}`,
          },
        ],
        settings,
        "chat",
        callOpts
      );

      const parsed = extractJsonObject(text);
      if (!parsed) {
        return NextResponse.json({ error: "笔记整理结果解析失败，请重试" }, { status: 502 });
      }
      return NextResponse.json({ usedMock: false, ...parsed });
    }

    if (action === "generate-guide") {
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      const rawStyle = typeof body?.guideStyle === "string" ? body.guideStyle : "intensive";
      const guideStyle: "intensive" | "skim" | "writing" =
        rawStyle === "skim" || rawStyle === "writing" ? rawStyle : "intensive";
      const rawSlices = Array.isArray(body?.paragraphSlices)
        ? (body.paragraphSlices as { index?: unknown; text?: unknown }[])
            .filter(
              (s): s is { index: number; text: string } =>
                Boolean(s) &&
                typeof s.index === "number" &&
                Number.isInteger(s.index) &&
                s.index >= 0 &&
                typeof s.text === "string" &&
                !isNonTextParagraph(s.text)
            )
            .slice(0, 24)
        : [];
      const paragraphs = Array.isArray(body?.paragraphs) ? (body.paragraphs as string[]) : [];
      const includeOverview = body?.includeOverview !== false;
      const slices =
        rawSlices.length > 0
          ? rawSlices
          : paragraphs
              .map((p, idx) => ({ index: idx, text: p }))
              .filter(({ text }) => typeof text === "string" && !isNonTextParagraph(text))
              .slice(0, 24);
      const numbered = slices.map(({ index, text }) => `[${index}] ${text}`).join("\n\n");

      const styleInstruction =
        guideStyle === "skim"
          ? `当前为【速读视角】：优先给出忠实流畅的逐段译文、每段简明段落功能（discourseRole，2-6字）与核心词组（每段0-2个），structures/nuancedWords/quiz 可省略以保持轻快。`
          : guideStyle === "writing"
          ? `当前为【写作仿写视角】：除了译文与地道表达 phrases，重点在 structures 中为高价值句式提供可直接套用的英文仿写模板（imitation），并在 subtext 中点评作者遣词造句技巧。`
          : `当前为【深度精读视角】：提供逐段译文、段落功能（discourseRole）、高价值词组（phrases）、熟词僻义（nuancedWords，仅当段内确有常见词以非常见义出现时填写）、指代消解（references，仅当段内有容易看混的 this/that/it/the former 时填写）、长难句 X-Ray 拆解（structures，含 segments 按原文顺序切分 core 主干 / modifier 修饰 / connector 连接），并在本批挑 1-2 个最有价值的段落附 1 道先猜后讲微互动快问（quiz）。`;

      const overviewSchema = includeOverview
        ? `  "zhTitle": "忠实自然的中文标题（不要标题党）",
  "intro": "100字左右的背景与核心内容说明，客观陈述",
  "questions": [{"question": "有助于理解主旨的问题", "hint": "简短阅读提示"}],
`
        : "";

      const systemPrompt = `你是英文外刊精读教练。${styleInstruction}
严格输出 JSON，不要代码块：
{
${overviewSchema}  "paragraphTranslations": {"0": "对应编号段落的准确中文译文"},
  "paragraphAnnotations": {
    "0": {
      "discourseRole": "段落功能短标签，如 立论 / 抛反例 / 机制拆解 / 举证 / 转折收束",
      "subtext": "可选：1句话点出作者潜台词、隐喻、文化典故或写作手法（无则省略）",
      "references": [{"pronoun": "this / it / the former", "refersTo": "指代前文具体内容"}],
      "nuancedWords": [{"word": "原段中真实出现的熟词", "commonMeaning": "常见义", "contextMeaning": "本文语境义", "note": "可选简注"}],
      "phrases": [
        {"text": "原段中真实出现的2-5词固定搭配/短语动词/习语", "lemma": "词典原形小写", "meaning": "贴合本句语境的简明中文释义", "kind": "phrasal-verb | idiom | collocation | phrase"}
      ],
      "structures": [
        {
          "sentence": "本段最值得拆解的1-2个长难句原句",
          "pattern": "简短句式标签",
          "skeleton": "精简英文主干",
          "breakdown": "1-2句平实中文说明主干与修饰关系",
          "segments": [{"text": "按原句顺序切分的连续片段（拼接即原句）", "role": "core | modifier | connector"}],
          "imitation": "可选：可套用的英文仿写骨架模板"
        }
      ],
      "quiz": {"question": "10秒精读快问（如指代/主干/态度）", "options": ["选项A", "选项B", "选项C"], "answerIndex": 0, "explanation": "1句解析"}
    }
  }
}
规则：
1. paragraphTranslations 和 paragraphAnnotations 的键必须与输入方括号中的段落编号一致。
2. phrases 与 nuancedWords 的词必须原样摘自对应英文段落，严禁编造。
3. structures 仅挑选结构复杂的长难句（每段 0-2 句），segments 切分必须忠实保留原句顺序；简单句不要强行拆解。
4. 所有 JSON 字符串内部严禁出现未转义的英文双引号 "，引用英文或中文术语请一律用「」或转义为 \\"。`;

      const { text, engineUsed } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: `英文标题：${docTitle}\n\n段落：\n${numbered}` },
        ],
        settings,
        "chat",
        { ...callOpts, jsonMode: true, maxTokens: 8192 }
      );

      let parsed = extractJsonObject(text);
      let finalText = text;
      if (!parsed) {
        // One automatic lightweight retry so DeepSeek / reasoning models never leave the user stuck
        const retryPrompt = `你是英文外刊精读教练。请严格输出单个合法 JSON 对象（不要任何解释、不要 Markdown 代码块、字符串内不要出现未转义的英文双引号 "）：
{
${overviewSchema}  "paragraphTranslations": {"0": "对应编号段落的准确中文译文"},
  "paragraphAnnotations": {
    "0": {
      "discourseRole": "2-6字段落功能",
      "phrases": [{"text": "原段2-5词搭配", "lemma": "原形小写", "meaning": "简明中文释义", "kind": "phrase"}]
    }
  }
}`;
        const retryRes = await callLLM(
          [
            { role: "system", content: retryPrompt },
            { role: "user", content: `英文标题：${docTitle}\n\n段落：\n${numbered}` },
          ],
          settings,
          "chat",
          { ...callOpts, jsonMode: true, maxTokens: 8192 }
        );
        finalText = retryRes.text;
        parsed = extractJsonObject(retryRes.text);
      }

      if (!parsed) {
        const trimmed = finalText.trim();
        const preview = trimmed.replace(/\s+/g, " ").slice(0, 60);
        const reason = !trimmed
          ? `模型(${engineUsed})返回内容为空，请检查模型配置或额度`
          : trimmed.includes("{") && !trimmed.endsWith("}")
          ? `模型(${engineUsed})输出被截断（${trimmed.length}字），请重试或切换模型`
          : `模型(${engineUsed})未返回合法 JSON（${trimmed.length}字：${preview}…）`;
        return NextResponse.json({ error: `双语译文解析失败（${reason}）` }, { status: 502 });
      }
      const paragraphByIndex = new Map<number, string>(slices.map((s) => [s.index, s.text]));
      const sanitizedAnnotations = sanitizeGuideAnnotations(
        parsed.paragraphAnnotations,
        paragraphByIndex,
        guideStyle
      );
      return NextResponse.json({
        usedMock: false,
        ...parsed,
        guideStyle,
        paragraphAnnotations: sanitizedAnnotations,
      });
    }

    if (action === "guide-paragraph") {
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      const index = Number(body?.index ?? body?.paragraphIndex);
      const rawParaText = typeof body?.text === "string" ? body.text : typeof body?.paragraphText === "string" ? body.paragraphText : "";
      const rawPrevText = typeof body?.prevText === "string" ? body.prevText : typeof body?.prevParagraph === "string" ? body.prevParagraph : "";
      const rawNextText = typeof body?.nextText === "string" ? body.nextText : typeof body?.nextParagraph === "string" ? body.nextParagraph : "";
      const paraText = rawParaText.trim().slice(0, 4000);
      const prevText = rawPrevText.trim().slice(0, 800);
      const nextText = rawNextText.trim().slice(0, 800);
      const rawStyle = typeof body?.guideStyle === "string" ? body.guideStyle : "intensive";
      const guideStyle: "intensive" | "skim" | "writing" =
        rawStyle === "skim" || rawStyle === "writing" ? rawStyle : "intensive";

      if (!Number.isInteger(index) || index < 0 || !paraText) {
        return NextResponse.json({ error: "缺少有效段落内容" }, { status: 400 });
      }

      const systemPrompt = `你是英文外刊精读教练。对下面这一个英文段落做${
        guideStyle === "writing" ? "写作仿写" : guideStyle === "skim" ? "速读逻辑" : "深度精读"
      }解析。严格输出 JSON，不要代码块：
{
  "translation": "准确自然的中文译文",
  "annotation": {
    "discourseRole": "段落功能短标签（2-6字）",
    "subtext": "可选：作者潜台词/隐喻/写作手法（1句话）",
    "references": [{"pronoun": "容易看混的指代词", "refersTo": "具体指代对象"}],
    "nuancedWords": [{"word": "原段真实出现的熟词", "commonMeaning": "常见义", "contextMeaning": "本文义", "note": "简注"}],
    "phrases": [{"text": "原段真实出现的2-5词词组", "lemma": "原形", "meaning": "语境释义", "kind": "phrasal-verb | idiom | collocation | phrase"}],
    "structures": [{
      "sentence": "本段核心长难句原句",
      "pattern": "句式标签",
      "skeleton": "英文主干",
      "breakdown": "平实中文拆解",
      "segments": [{"text": "按原句顺序切分", "role": "core | modifier | connector"}],
      "imitation": "可套用的英文仿写模板"
    }],
    "quiz": {"question": "1道精读理解快问", "options": ["选项A", "选项B", "选项C"], "answerIndex": 0, "explanation": "1句解析"}
  }
}
严禁编造段落中未出现的词组或熟词。`;

      const ctxParts = [
        `文章标题：${docTitle}`,
        prevText ? `上一段参考：${prevText}` : "",
        `目标段落 [${index}]：\n${paraText}`,
        nextText ? `下一段参考：${nextText}` : "",
      ].filter(Boolean);

      const { text } = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: ctxParts.join("\n\n") },
        ],
        settings,
        "chat",
        { ...callOpts, jsonMode: true, maxTokens: 4096 }
      );

      const parsed = extractJsonObject(text);
      if (!parsed) {
        return NextResponse.json({ error: "单段精讲解析失败，请重试" }, { status: 502 });
      }
      const paragraphByIndex = new Map<number, string>([[index, paraText]]);
      const sanitizedMap = sanitizeGuideAnnotations(
        { [String(index)]: parsed.annotation },
        paragraphByIndex,
        guideStyle
      );
      return NextResponse.json({
        usedMock: false,
        index,
        translation: typeof parsed.translation === "string" ? parsed.translation.trim() : "",
        annotation: sanitizedMap[String(index)] || null,
        guideStyle,
      });
    }

    if (action === "check-imitation") {
      const originalSentence = String(body?.originalSentence || "").trim().slice(0, 600);
      const pattern = String(body?.pattern || "").trim().slice(0, 120);
      const imitationTemplate = String(body?.imitationTemplate || "").trim().slice(0, 300);
      const userSentence = String(body?.userSentence || "").trim().slice(0, 600);
      if (!userSentence) {
        return NextResponse.json({ error: "请先输入你的仿写英文句子" }, { status: 400 });
      }
      const { text } = await callLLM(
        [
          {
            role: "system",
            content:
              '你是英语写作精读教练。请点评用户基于指定句型的英文仿写，严格返回 JSON（不要 Markdown 代码块）：{"score": 1到10的整数, "isNatural": true或false, "feedback": "60字以内的精准中文点评（先肯定亮点再指出语法/搭配问题）", "polished": "母语者级别的地道英文润色版"}。',
          },
          {
            role: "user",
            content: [
              pattern ? `目标句型：${pattern}` : "",
              imitationTemplate ? `仿写模板：${imitationTemplate}` : "",
              originalSentence ? `原句参考：${originalSentence}` : "",
              `用户仿写：${userSentence}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
        settings,
        "chat",
        callOpts
      );
      const parsed = extractJsonObject(text) as {
        score?: number;
        isNatural?: boolean;
        feedback?: string;
        polished?: string;
      } | null;
      const score =
        typeof parsed?.score === "number" && Number.isFinite(parsed.score)
          ? Math.max(1, Math.min(10, Math.round(parsed.score)))
          : 7;
      return NextResponse.json({
        usedMock: false,
        score,
        isNatural: Boolean(parsed?.isNatural ?? score >= 8),
        feedback:
          typeof parsed?.feedback === "string" && parsed.feedback.trim()
            ? parsed.feedback.trim()
            : text.trim().slice(0, 220),
        polished:
          typeof parsed?.polished === "string" && parsed.polished.trim()
            ? parsed.polished.trim()
            : userSentence,
      });
    }

    if (action === "retell-feedback") {
      const docTitle = String(body?.docTitle || "").slice(0, 200);
      const docSummary = String(body?.docSummary || "").slice(0, 2000);
      const retelling = String(body?.retelling || "").trim().slice(0, 5000);
      if (!retelling) {
        return NextResponse.json({ error: "请先写一段复述" }, { status: 400 });
      }
      const { text } = await callLLM(
        [
          {
            role: "system",
            content:
              "请点评读者对文章的复述。直接给出三部分：1）复述准确的地方；2）遗漏或偏离原文的点；3）一个可以直接替换使用的地道英文表达。总计 180 字以内，不要客套话。",
          },
          {
            role: "user",
            content: `文章：《${docTitle}》\n参考摘要：${docSummary}\n\n读者复述：${retelling}`,
          },
        ],
        settings,
        "chat",
        callOpts
      );
      return NextResponse.json({ usedMock: false, feedback: text.trim() });
    }

    if (action === "ask-library") {
      const question = String(body?.question || "").trim().slice(0, 2000);
      const libraryContext = String(body?.libraryContext || "").trim().slice(0, 10000);
      const history = Array.isArray(body?.history)
        ? (body.history as { role?: unknown; content?: unknown }[])
            .filter(
              (m): m is { role: "user" | "assistant"; content: string } =>
                (m?.role === "user" || m?.role === "assistant") &&
                typeof m?.content === "string" &&
                Boolean(m.content.trim())
            )
            .slice(-6)
        : [];
      if (!question) {
        return NextResponse.json({ error: "请输入你想向知识库提问的内容" }, { status: 400 });
      }

      const systemPrompt = `你是用户的「个人英语阅读知识库顾问（Ask Your Library）」。
请严格基于下方从用户个人文库、生词卡、划线金句、概念卡、康奈尔笔记与伴读记录中检索出的带编号素材（[1]、[2]...）作答：
1. 用中文直接、有条理地综合回答，保留关键英文术语与原句表达；不要寒暄或客套。
2. 每当引用某条素材的观点、例句或笔记时，必须在句末标注对应编号（如 [1] 或 [1][3]），方便用户点击溯源。
3. 善于发现跨文章的关联、对比与共同主题；如果现有知识库素材不足以回答问题，请坦诚说明缺少哪部分资料，严禁编造用户没读过的内容。

【检索到的个人知识库素材】
${libraryContext || "（当前知识库暂无匹配素材）"}`;

      const llmMessages = [
        { role: "system" as const, content: systemPrompt },
        ...history.map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
        { role: "user" as const, content: question },
      ];

      const { text, engineUsed } = await callLLM(llmMessages, settings, "chat", callOpts);
      return NextResponse.json({ usedMock: false, engineUsed, answer: text.trim() });
    }

    return NextResponse.json({ error: "不支持的请求类型" }, { status: 400 });
  } catch (error) {
    if (error instanceof AIConfigError) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof AIProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "AI 请求失败" },
      { status: 502 }
    );
  }
}
