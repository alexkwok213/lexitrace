# 多 AI 协作交接板（Handoff Log）

> 每次新会话开工先读顶部「当前状态」与「待推进事项」；每次发版或阶段收尾后更新顶部状态（只保留最近 ~10 条里程碑，防止噪音膨胀）。

## 当前生产基线
- **线上版本**：`v1.13.10`（阿里云 ECS 主站与 Vercel 海外站同步发布）
- **单测基线**：138 pass / 0 fail（2 skipped），`tsc --noEmit` 0 错误，`/app` 首屏 `201 kB`
- **工作区状态**：干净。

## 待推进事项
- 暂无阻断项；新窗口按 `AGENTS.md` 规范从当前基线继续迭代。

---

## 最近里程碑交接记录（Codex & Gemini）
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
