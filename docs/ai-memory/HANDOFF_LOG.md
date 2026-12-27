# 多 AI 协作交接板（Handoff Log）

> 每次新会话开工先读顶部「当前状态」与「待推进事项」；每次发版或阶段收尾后更新顶部状态（只保留最近 ~10 条里程碑，防止噪音膨胀）。

## 当前生产基线
- **线上版本**：`v1.14.0`（Phase 1–15 全链路知识库大版本，阿里云 ECS 主站与 Vercel 海外站同步发布）
- **单测与构建基线**：155 tests（153 pass / 0 fail / 2 skipped），`tsc --noEmit` 0 错误，`LEXITRACE_STANDALONE=1 npm run build` 通过，`/app` 首屏 `236 kB`（First Load JS `354 kB`，0 新增依赖）。

## 待推进事项
- 暂无阻断项；新窗口按 `AGENTS.md` 规范从当前基线继续迭代。

---

## 最近里程碑交接记录（Codex & Gemini）
- **2026-12-28 | `v1.14.0`（Phase 1–15，双站已上线）| Gemini**：① 写入北极星愿景与「系统融合/防重复造轮子/帕累托改进」铁律至 `AGENTS.md`；② Phase 1 修复 8 项 P0/P1/P2 Bug；③ Phase 2 落地 `⌘K` 全库搜索、跨篇生词高亮、单篇 Obsidian 与 Anki TSV 导出、JSON 合并导入；④ Phase 3 落地语境填空、跨文档关联推荐、首页每日知识回响、金句库与 7 日精读周报导出、阅读器键盘流；⑤ Phase 4 升级长难句 5 步精读法 + 语境深度讨论、单句 Obsidian 卡片复制、阅读器 `?` 快捷键速查弹层；⑥ Phase 5 落地按篇专项复习 + 7 日复习预告、概念库与康奈尔笔记导出、生词库按篇筛选与高频排序；⑦ Phase 6 抽取 `downloadTextFile` 与 `buildDocVocabIndex` 消除重复造轮子，修复首页回响错跳并打通 3 条阅读/生词上下文直达链路；⑧ Phase 7 闭环 `Vocab ↔ Concept` 双向图谱、`⌘K`/首页回响精准定位概念与康奈尔笔记（修复旧 `notesDocId` 遮蔽）、查词记录「已收藏」直达词卡；⑨ Phase 8 新增 `findVocabInSentence`（复用词形变体匹配）打通 `Sentence ↔ Vocab` 双向图谱、为句子库接入一键 AI 精读拆解与 Markdown 渲染，并在康奈尔笔记页补齐「回原文」直达与手动增删线索问答（离线可用）；⑩ Phase 9 复用 `useReaderSpeech` 落地阅读器「专注逐段模式 (`F`)」、听读快捷键 `L` + 朗读段高亮联动，以及文库「以读代背 · 含在学生词」筛选与徽章；⑪ Phase 10 升级 `global-search.ts` 支持中英多词检索与 `buildLibraryAskContext` 溯源上下文，并在 `⌘K` 弹层融合「搜全库 | 问知识库 AI」多轮跨文章问答；⑫ Phase 11 对标 Stirling-PDF，在 `pdf-parser.ts` 新增 `parsePageRanges` 与分章页码范围筛选，在 `pdf-position.ts` 新增 `getPdfTotalPages` / `paragraphForPdfPage` / `searchDocumentParagraphs`，并在 `ReaderView` 落地「跨页全书搜索 (`/`)」与「原版 PDF 页码直达跳转 (`PDF P.xx / N`)」；⑬ Phase 12 在 `ReaderView` 讲解模式新增「逐段 / 左右双栏」中英对照精读布局（`lexitrace.bilingualLayout`），并在 `GlobalSearchModal` 新增「问知识库 AI」一键「存为笔记」；⑭ Phase 13 在 `knowledge-export.ts` 实现零依赖 UTF-8 `createZipArchive` 与 `exportObsidianVaultZip`（一键打包整座 Obsidian 知识库含 MOC 复盘台），并在 `ReviewView` 语境填空接入「主动拼写输入 + Levenshtein 容错核对」；⑮ Phase 14 在 `knowledge-links.ts` + `StudyHistoryView` 新增「高频漏网生词（查过 ≥2 次尚未收入词本）」智能卡片与「一键全部收入」，并在 `HomeDashboardView` + `GlobalSearchModal` + `app/page.tsx` 打通首页「问知识库」直达入口与全局 `⌘⇧K` 快捷键；⑯ Phase 15 在 `knowledge-export.ts` 新增 `exportArticleToPrintableHtml` + `openPrintableHtmlWindow`（`ReaderView` 工具栏一键打印 / 另存双语精读讲义 PDF，含正文双栏对照、生词表、长难句批注、概念与康奈尔笔记，弹窗受阻时自动降级下载 HTML），并在 `reader-stats.ts` + `ReaderView` 新增「预计精读耗时与难度分级」元信息及快捷键速查表补全 `⌘⇧K`。
- **2026-12-27 | `v1.13.10` | Gemini**：将 `globals.css` 中 `.apple-*` 纳入 `@layer components` 并为 `.apple-segmented > button` 补齐 `inline-flex items-center justify-center gap-1.5`，根治单词页、设置弹窗、登录弹窗等全站分段菜单与按钮错位问题，并沉淀至 `LESSONS_LEARNED.md` 与 `ARCHITECTURE_INVARIANTS.md`。双站已上线。
- **2026-12-27 | `v1.13.9` (`fed6720`) | Gemini**：第一性原理重构 `VocabView` 并联动升级 `ReviewView`——接入完整 `OxfordEntryPanel`（`full=1` + `AbortController`）、英/美真人 MP3 与 TTS 统一音频控制器、阅读优先的「我的释义 & 记忆备注」卡片、掌握度与 SRS 调度联动（`applyManualVocabStatus`）、`[权威词典 | 原文语境]` 分段切换、原句朗读与复习页显示 `personalNote`。双站已上线。
- **2026-12-27 | `docs` (`714a97f`) | Gemini**：建立跨 AI 共享记忆体系（`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` + `docs/ai-memory/*`），通过 `oracle_redteam.py` 100/100 验收。
- **2026-12-27 | `v1.13.8` (`44c6191`) | Gemini**：新增 `publish-date.ts`，网页/HTML 与 PDF 发布日期识别、旧文档自动补齐（`CONTENT_CLEANUP_VERSION = 2`），并在文库排序/列表/卡片、阅读页标题区、导入预览与编辑弹窗三处集成。双站已上线。
- **2026-12-27 | `v1.13.7` (`b4fb6c3`) | Gemini**：新增版本化自动净化引擎 `doc-cleanup.ts` + 零依赖 `web-tail-cleanup.ts`（确保 `/app` 首屏不引入 `parse5`），启动同步后自动清理旧网页尾部杂项与网址图注且保护已有划线。双站已上线。
- **2026-12-27 | `v1.13.6` (`1f4dacc`) | Gemini**：导入弹窗 7 栏融合为 `[网页 | 文件 | 文本]` 3 栏；图片 URL/文件名图注双层清洗与相邻重复插图去重；网页提取新增 DOM 噪声过滤与中英文尾部推荐截断。双站已上线。
- **2026-12-27 | `v1.13.5` (`aa4a105`) | Gemini**：放大桌面左栏导航、顶栏标签、目录与标注字号并收敛鼠标点击聚焦蓝框为 `focus-visible`。双站已上线。
- **2026-12-27 | `v1.13.3–v1.13.4` (`4596e55`, `572e5a8`) | Gemini**：修复双语 PDF 中英混行、CJK 多余空格与连字拆词；双语侧栏目录折叠紧邻中文译名。双站已上线。
- **2026-12-27 | `v1.13.1–v1.13.2` (`3edc20c`, `ca8f3d4`) | Gemini**：两级云端大书正文缓存（L1 内存 + L2 IndexedDB）、左栏拖拽调宽、移除原版 PDF 大文件本地缓存并升级目录真实章节恢复。双站已上线。
- **2026-12-27 | `v1.13.0` (`f8ddcfc`) | Codex + Gemini 联合**：融合 Codex 的云端懒加载书目/PDF 去重/`cloudDelta` 与 Gemini 的右栏默认伴读、页面配色单排、单词/词组分离保存、左栏融合，修复 `bodyDeferred` 编辑写回并完成桌面浏览器端到端验证。双站已上线。
