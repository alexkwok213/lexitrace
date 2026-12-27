# LexiTrace 实战踩坑档案（Lessons Learned）

> 按时间倒序沉淀 Codex 与 Gemini 在本项目中真实踩过并彻底解决的工程坑。每个新窗口遇到类似问题先查本档案，禁止重复踩坑。
>
> **新增条目模板**：`### [日期 / 版本] 标题` → 现象 / 根因 / 铁律 / 验证与文件。

---

### [2026-12-28 / v1.14.0] `outbox-merge` 丢弃已存在文档的离线编辑 & `custom_skills`/清空伴读缺少显式云端删除
- **现象**：① 离线编辑或断网时对**云端已存在文章**新增的词卡、划线、康奈尔笔记、概念卡与伴读记录，在重连恢复 outbox 时被 `recoveredIds.has(docId)` 误过滤全部丢弃；② 删除自定义 AI 伴读技能或清空某篇文章的伴读对话后刷新，旧数据会从 Supabase 复活。
- **根因**：① `outbox-merge.ts` 只把 outbox 中「新文档」加入 `recoveredIds`，导致所有挂在现有文档上的子实体全被过滤；② `sync-tombstones.ts` 与 `supabase/knowledge.ts` 未把 `customSkillIds` 和 `clearedChatDocIds` 纳入显式删除与墓碑集合。
- **铁律**：① outbox 恢复必须覆盖「已存活云端文档 + 新恢复文档」的并集，同时按结构化 `OutboxExcludeIds` 排除待删墓碑，避免复活已删项；② 所有支持删除/清空的云端表（含 `custom_skills`、`chat_messages`）都必须走显式删除参数与墓碑通道。
- **验证与文件**：见 `src/lib/outbox-merge.ts`、`src/lib/sync-tombstones.ts`、`src/lib/supabase/knowledge.ts`、`src/app/api/state/route.ts`、`tests/knowledge-base.test.ts`。

### [2026-12-27 / v1.13.10] `globals.css` 未包 `@layer components` 与 `.apple-segmented > button` 缺 flex 导致全站菜单错位
- **现象**：① 单词页 `[牛津词典 | 原文语境 (1)]` 图标顶在左上角、文字掉到第二行；② 设置弹窗 `apple-segmented w-full grid` 的 `grid` 不生效，顶部标签缩在左侧；③ `hover:bg-*` 等工具类被无层 `.apple-*` 覆盖。
- **根因**：① Tailwind v4 默认 `svg { display: block; }`，而 `.apple-segmented > button` 缺少 `display: inline-flex; align-items: center; justify-content: center; gap: 6px;`；② `globals.css` 中 `.apple-*` 未放入 `@layer components`，按 CSS Cascade Layers 规则无层样式永远高于 `@layer utilities`。
- **铁律**：① 所有自定义组件类必须放在 `@layer components { ... }` 内；② 任何可承载图标+文字的按钮组件（如 `.apple-segmented > button`）必须默认 `display: inline-flex; align-items: center; justify-content: center;`；③ 遇到一处排版错位，必须 AST 扫描全站同源组件一次性根治。
- **验证与文件**：见 `src/app/globals.css`、`src/components/VocabView.tsx`、`src/components/SettingsModal.tsx`、`src/components/CloudSyncModal.tsx`。

### [2026-12-27 / v1.13.7] 首屏包误打入 `parse5` 膨胀 52 KB
- **现象**：新增 `doc-cleanup.ts` 接入 `/app/page.tsx` 后，`next build` 显示 `/app` First Load JS 从 `309 kB` 暴涨至 `361 kB`（+52 KB）。
- **根因**：`doc-cleanup.ts` 从 `html-import.ts` 导入了 `findTrailingBoilerplateCutIndex`，顺带把静态引入的 `parse5` HTML 解析器打包进了客户端首屏 chunk。
- **铁律**：凡被客户端首屏引用的纯逻辑，必须拆到零外部依赖模块（如 `src/lib/web-tail-cleanup.ts`、`src/lib/publish-date.ts`）；每次 `next build` 必须核对 `/app` 路由体积。
- **验证与文件**：拆分后 `/app` 回落至 `194 kB / 311 kB`；见 `src/lib/web-tail-cleanup.ts`、`src/lib/doc-cleanup.ts`。

### [2026-12-27 / v1.13.6] 网页尾部非正文推荐 + 中文阈值过严 + URL 图片图注
- **现象**：导入 Google Cloud Blog 时，① `<img alt="https://storage.googleapis.com/...">` 直接渲染在图片下方；② `<article>` 内部用混淆类名包裹 `Posted in` 与 `Related articles` 4 张卡片（19 段杂项混入正文）；③ 初始用 180 英文字符阈值防误截时，较短中文文章的「推荐阅读」未触发截断。
- **根因**：① 外部站点常把图片 URL 或文件名填进 `alt`；② 现代站点不用 `<aside>`/`<footer>` 而是用混淆 CSS 类把推荐塞进 `<article>`；③ 中文每字信息密度约为英文的 2.5 倍。
- **铁律**：① 图片图注必须同时在**提取期**与**渲染期**经 `sanitizeImageCaption(alt, url)` 清洗，确保旧文章零重导即生效；② 网页去噪采用「DOM 语义容器过滤 + 文末标题/分类尾巴截断」双层防线，字数阈值按中英文等效长度计算（CJK × 2.5）。
- **验证与文件**：Google Cloud 原文实测从 84 段收敛为 65 段、3 张去重插图无 URL 图注；见 `src/lib/media-blocks.ts`、`src/lib/html-import.ts`、`tests/html-import.test.ts`。

### [2026-12-27 / v1.13.5] `verify.mjs` 在 ECS 上误报 `ECONNREFUSED 127.0.0.1:3000`
- **现象**：直接执行 `node /tmp/verify.mjs https://read.bigfamily-ai.cn` 报错连接 `127.0.0.1:3000` 拒绝。
- **根因**：`deploy/aliyun/verify.mjs` 不读位置参数，而是读环境变量 `BASE_URL`、`NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`（位于 ECS `/opt/lexitrace/runtime.env`）。
- **铁律**：在 ECS 跑验收必须先 `set -a; source /opt/lexitrace/runtime.env; set +a` 并传 `BASE_URL=http://127.0.0.1:3178`。
- **验证与文件**：见 `deploy/aliyun/verify.mjs` 与 `docs/ai-memory/RELEASE_RUNBOOK.md`。

### [2026-12-27 / v1.13.3–v1.13.4] 双语 PDF 排版混行、中文乱空格、连字拆词与双语目录翻倍
- **现象**：中英对照 PDF 导入后出现：① 英文正文与中文标题挤在同一段；② 中文字符间出现多余空格（`福尔摩斯先 生`、`大 学`）；③ `officers` 被拆成 `o ffi cers`；④ 侧栏目录每个英文标题下重复一条中文译名。
- **根因**：PDF 底层字块按行距/字距拼接，未识别中英文语种边界、未压缩 CJK 字间细微偏移空格、未放宽连字（`\ufb00–\ufb06`）字距容差；目录提取未折叠紧邻英文标题的中文翻译行。
- **铁律**：解析层处理中英边界分段、CJK 空格清理与连字容差；目录层（`extractDocToc`）用 `collapseAdjacentBilingualTocPairs` 仅在侧栏目录折叠紧邻中文译名，正文双语内容保留不动。
- **验证与文件**：见 `src/lib/pdf-parser.ts`、`src/lib/doc-meta.ts`、`tests/pdf-parser.test.ts`、`tests/doc-meta.test.ts`。

### [2026-12-27 / v1.13.1–v1.13.2] 阿里云 ECS 实际运行方式与 standalone 构建门控
- **现象**：① 用 `rg` 搜不到部署记录；② 直接跑 `npm run build` 找不到 `.next/standalone`；③ 试图跑 `deploy/aliyun/stage.sh` 与现网 3178 端口冲突。
- **根因**：① 真实部署台账在 `.vercel/ecs/status.md`（被 `.gitignore` 忽略，`rg` 默认跳过）；② `next.config.ts` 用 `LEXITRACE_STANDALONE=1` 门控 `output: "standalone"`；③ 生产由 `systemd` (`lexitrace.service`) 运行独立 Node 24，**Docker 已禁用**，`stage.sh` 仅用于首次冷启动。
- **铁律**：涉及部署必先直接 `read_file` 读取 `.vercel/ecs/status.md`；打包 ECS 必用 `LEXITRACE_STANDALONE=1 npm run build`，且 macOS 打包必带 `COPYFILE_DISABLE=1` 并排除 `node_modules`（在 Linux 复用上版 `node_modules`）。
- **验证与文件**：见 `next.config.ts`、`docs/ai-memory/RELEASE_RUNBOOK.md`。

### [2026-12-27 / v1.13.0] `bodyDeferred` 大书修订丢失正文 & Tailwind 动态前缀失效 & Node 测试加载器
- **现象**：① 对延迟加载的云端大书编辑段落后刷新，修改未保存；② 写成 ``lg:${ts.muted}`` 的响应式类在生产包不生效；③ `node --loader` 在当前 Node 版本报错。
- **根因**：① 编辑 `activeDoc` 时未清除 `bodyDeferred: true`，导致 `cloudDelta` 将其 `paragraphs` 置空跳过写正文；② Tailwind JIT 只能静态提取完整类名；③ Node 24 推荐 `--import` 注册 `registerHooks`。
- **铁律**：① 修改大书正文必须清除 `bodyDeferred`；② 永远写完整静态 Tailwind 类名；③ 单测统一用 `node --import ./tests/ts-resolve.mjs --test tests/*.test.ts`。
- **验证与文件**：见 `src/app/app/page.tsx`、`src/lib/cloud-delta.ts`、`tests/ts-resolve.mjs`、`tests/catalog.test.ts`。
