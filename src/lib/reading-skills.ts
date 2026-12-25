export type SkillCategory = "overview" | "deep" | "action" | "language" | "custom";

export interface ReadingSkill {
  id: string;
  category: SkillCategory;
  name: string;
  shortDesc: string;
  prompt: string;
  isCustom?: boolean;
}

export const SKILL_CATEGORIES: { id: SkillCategory; label: string }[] = [
  { id: "overview", label: "速览" },
  { id: "deep", label: "吃透" },
  { id: "action", label: "落地" },
  { id: "language", label: "英语" },
  { id: "custom", label: "自定义" },
];

export const BUILTIN_READING_SKILLS: ReadingSkill[] = [
  // 1. 速览与框架 (Inspectional)
  {
    id: "skill-summarize",
    category: "overview",
    name: "总结（Summarize）",
    shortDesc: "一句话主旨 + 3-5 要点 + 结论建议",
    prompt:
      "请你作为高效信息分析师，对当前文章进行结构化总结（中文为主，关键术语保留英文），严格按以下 3 部分输出：\n1. **核心主旨（Core Message）**：用一句话概括这篇文章的主题；\n2. **核心要点（Key Takeaways）**：用项目符号提炼 3–5 条最关键的论点与事实；\n3. **结论与建议（Conclusion / Advice）**：简明陈述作者的最终结论或给读者的实践建议。\n要求：简洁、客观、中立，帮助我快速把握全局。",
  },
  {
    id: "skill-inspectional",
    category: "overview",
    name: "3 分钟检视阅读",
    shortDesc: "核心命题、主线结论与精读价值",
    prompt:
      "请按《如何阅读一本书》的「检视阅读」方法，在 300 字内为我快速拆解这篇文章：1）作者最核心的 1 个命题是什么；2）全文的 3 个关键结论；3）这篇文章最值得精读的 1-2 个章节/段落是哪部分，为什么。",
  },
  {
    id: "skill-structure",
    category: "overview",
    name: "金字塔逻辑树",
    shortDesc: "梳理章节因果与论证脉络",
    prompt:
      "请按金字塔原理，用清晰的层级大纲画出这篇文章的论证逻辑树：问题背景 → 核心瓶颈/矛盾 → 关键解法（分点因果关系）→ 实证结果或边界结论，帮我一眼看穿作者的写作骨架。",
  },
  {
    id: "skill-sq3r",
    category: "overview",
    name: "SQ3R 预习提问",
    shortDesc: "生成 4 个带着读的高价值问题",
    prompt:
      "请使用 SQ3R 阅读法，在我深入精读前，针对这篇文章最关键的转折点生成 4 个高价值引导问题（先只列出问题和每个问题对应的阅读关注点，不要直接剧透全部答案，让我带着问题去读）。",
  },

  // 2. 深度吃透 (Analytical)
  {
    id: "skill-explain",
    category: "deep",
    name: "解释（Explain）",
    shortDesc: "去行话 + 生活类比 + 典型使用场景",
    prompt:
      "请用通俗易懂的语言，解释我当前引用的内容（若未引用特定段落，则解释这篇文章最核心的概念）。\n要求：\n1. **去行话（De-jargonize）**：避开晦涩专业术语，把复杂概念翻译成大白话；\n2. **用类比（Use Analogies）**：如果概念抽象，必须用生活中的类比或具体例子讲透；\n3. **讲场景（Context）**：简要说明这个词/概念通常用在哪些真实场景，以及它在本文语境中起到什么作用。",
  },
  {
    id: "skill-feynman",
    category: "deep",
    name: "费曼类比讲解",
    shortDesc: "用生活比喻把硬核概念讲透",
    prompt:
      "请用「费曼学习法」把这篇文章最核心、最抽象的技术/思想概念讲给我听：避免堆砌术语，必须用一个贴近日常生活的生动类比来解释底层原理，并顺手点出这个类比和真实机制之间最关键的差异。",
  },
  {
    id: "skill-first-principles",
    category: "deep",
    name: "第一性原理拆解",
    shortDesc: "剥离表层案例，还原底层约束",
    prompt:
      "请用「第一性原理」深度剖析这篇文章：剥离具体的工具名和表层案例，提炼出 1）作者面对的最底层物理/工程约束是什么；2）旧范式为什么失效；3）这套方法背后可长期复用的本质规律是什么。",
  },
  {
    id: "skill-socratic",
    category: "deep",
    name: "苏格拉底追问",
    shortDesc: "AI 连续反问检验是否真懂",
    prompt:
      "现在请你扮演苏格拉底式导师：不要直接给我总结，而是针对这篇文章最容易让人似懂非懂的细节，向我提出第 1 个直击本质的问题，等我回答后再根据我的理解继续追问并纠偏。",
  },

  // 3. 批判与落地 (Critical & Actionable)
  {
    id: "skill-devils-advocate",
    category: "action",
    name: "魔鬼代言人挑刺",
    shortDesc: "隐含前提、局限性与反例审视",
    prompt:
      "请扮演「魔鬼代言人」对这篇文章进行批判性审视：1）作者哪些结论依赖了未明说的隐含前提或特定规模条件；2）在普通小团队或不同场景下可能失效的 2-3 个坑是什么；3）有哪些值得警惕的幸存者偏差或反例。",
  },
  {
    id: "skill-ria",
    category: "action",
    name: "RIA 拆书行动清单",
    shortDesc: "转化为明天能落地的 3 个动作",
    prompt:
      "请用「RIA 拆书帮」方法帮我把这篇文章落地：1）I（用通俗大白话重述核心机制）；2）A1（联想我日常工作/学习中常见的痛点场景）；3）A2（给出 3 条具体、可量化、明天就能开始执行的微行动清单）。",
  },
  {
    id: "skill-elevator",
    category: "action",
    name: "讲给同事听（口播稿）",
    shortDesc: "60 秒团队分享与金句提炼",
    prompt:
      "假设明天周会我有 60 秒向团队分享这篇文章，请帮我写一段自然、有洞察、像真人说话的口播稿（200-250字），最后附带 1 句适合做标题/金句的中英双语总结。",
  },

  // 4. 英语精读专项 (Language Mastery)
  {
    id: "skill-collocations",
    category: "language",
    name: "地道表达与词伙",
    shortDesc: "挑 5 个母语者高频搭配 + 造句",
    prompt:
      "请从这篇文章的英文原文中，精选 5 个最地道、在技术讨论或英文写作里极高频的词伙/动词短语（collocations），每条给出：英文原表达、中文精准意译、文章原句节选，以及 1 个适合我在工作汇报里直接套用的仿写例句。",
  },
  {
    id: "skill-long-sentences",
    category: "language",
    name: "长难句解剖室",
    shortDesc: "挑 3 句最难长句划主干拆从句",
    prompt:
      "请从这篇文章里挑出结构最精妙、最难读懂的 3 句英文长难句。对每一句分别输出：1）英文原句；2）剥离修饰后的核心主干；3）从句/插入语/非谓语成分拆解；4）自然流畅的中文译文；5）一句话总结可借鉴的英文写作句型。",
  },
  {
    id: "skill-back-translation",
    category: "language",
    name: "中译英逆向仿写",
    shortDesc: "先给中文让我回译，再逐字点评",
    prompt:
      "请从本文挑选 2 句表达非常地道的英文句子，做「中译英逆向仿写练习」：现在先只给我这两句的中文意思 + 每句 2 个关键词提示（先不要暴露英文原句！），等我回复我的英文翻译后，再把原文亮出来逐字对比点评。",
  },
];
