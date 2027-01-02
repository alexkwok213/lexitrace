# LexiTrace 架构不变量（Architecture Invariants）

> 以下不变量经过多轮线上事故与 Codex/Gemini 联合验证沉淀。任何功能改动都**不得破坏**下列约束；确需调整时必须同步更新对应单测与本文档。

## 1. 云同步、增量传输与墓碑保护
- **延迟正文大书不得写空云端**：`doc-book-*` 文档目录拉取时可能带 `bodyDeferred: true` 且 `paragraphs: []`。
  - 未修改正文时，`src/lib/cloud-delta.ts` 会继续以 `bodyDeferred: true, paragraphs: []` 发送元数据更新，服务端不得借此把数据库里的正文覆盖为空；
  - 一旦用户真正修改正文（如修订段落），必须在 `activeDoc` 写回状态时同步清除 `bodyDeferred`，否则正文改动会被静默丢弃。
- **显式删除必须走墓碑**：`src/lib/sync-tombstones.ts` 保护文档及子表（highlights / vocab_cards / concepts / lookup_history），严禁因某个旧标签页的过期快照复活已删除文档。
- **元数据白名单同步**：新增任何 `DocumentMeta` 字段时，**必须同时更新** `src/lib/types.ts` 与 `src/lib/doc-meta.ts` 中的 `sanitizeDocumentMeta()`，否则 Supabase 读写层（`src/lib/supabase/knowledge.ts`）会在序列化时静默丢弃该字段。

## 2. 两级书本正文缓存（速度与一致性）
- `src/lib/book-body-cache.ts` 实现 L1 内存 + L2 IndexedDB 正文缓存，键为 `userId:bookId`，版本校验走 `bookBodyVersion(doc)`。
- **收藏/改标签/阅读进度不得击穿正文缓存**；只有正文真实变更（段落数/修订时间戳/版本改变）才失效重拉。
- 自 v1.19.0 起，原 PDF 与正文缓存分开。浏览器按账号和文档在 `lexitrace-pdf-sources` 保存 Blob，访客只存本机。不要在启动时清除此库。原件不得放进目录、正文或增量 JSON。
- 登录后先确认文档落库，再按 `用户 ID / SHA-256 / 分块序号-总块数` 上传到私有桶 `lexitrace-pdfs`。每块最多 4 MiB，客户端用当前会话访问。仅打开原版且缺本机文件时下载，校验摘要后再渲染。新环境需先执行 `supabase/migrations/202701020001_pdf_sources.sql`。
- 整本书沿用 `meta.pdfHash`，旧记录和独立章节可用 `meta.pdfSourceHash` 关联原件。仅显式删除文档时尝试清理原件，存储策略保护仍有引用的分块。关联和切换视图均不得重建正文或迁移标注偏移。

## 3. 索引保序与版本化自动净化（`CONTENT_CLEANUP_VERSION`）
- `src/lib/doc-cleanup.ts` 负责在应用启动加载后自动升级过往文档（网页尾部推荐裁切、图片 URL 图注清洗、发布日期补齐）。
- **铁律 1（零错位）**：任何自动净化规则**只能**「裁切末尾段落」或「原地修改非正文块（如图片图注）/ 元数据」，**严禁**自动增删正文中间段落或修改已有划线段落的字符长度（会破坏 `paragraphIndex`、`startOffset`、`endOffset`）。
- **铁律 2（保护用户操作）**：裁切尾部前必须校验 `highlights`、`lookupHistory` 与 `meta.revisions`，只要任一记录落在被裁尾部区间，自动跳过不删；裁切后同步钳位 `readingProgress` 的 `lastParagraphIndex` / `maxParagraphIndex`。
- **铁律 3（零无效写入）**：未发生实质改动的文档必须保持**原对象引用不变**，确保 `cloudDelta` 不向云端重传未改动文档。

## 4. 客户端首屏体积隔离
- Next.js `/app` 路由为重交互客户端页，必须防止服务端/重型库静态泄漏进首屏包：
  - `parse5` 仅允许存在于 `src/lib/html-import.ts`（客户端仅在 `WebImport.tsx` 上传 HTML 时动态 `import()`）；
  - 凡被 `/app/page.tsx`、`ReaderView`、`LibraryView` 等首屏组件直接引用的规则（如尾部清理、日期归一化、图注清洗），必须抽离到**零外部依赖的纯模块**（`web-tail-cleanup.ts`、`publish-date.ts`、`media-blocks.ts`）。

## 5. 双站架构与无感权限降级
- **国内主站（Aliyun ECS）**：`LEXITRACE_HOSTED=1`，`LEXITRACE_RELAY_ORIGIN` 指向海外 Vercel 站；海外站 `relay: false` 作为公开网页抓取中转节点。
- **牛津 HKOUP 词典权限隔离**：`/api/dictionary` 仅当 `HKOUP_OWNER_ID` 与当前已登录用户匹配且为同源请求时返回 `oxford` 字段与音频资产；访客或其他账号必须平滑降级至内置 ECDICT + 浏览器 TTS，零报错、零越权。
- **本地 CLI 禁用**：托管环境（`LEXITRACE_HOSTED=1`）禁止暴露本机文件扫描与本地 CLI 执行。

## 6. 单词与词组分离及 SRS 一致性
- 单词本按 `src/lib/vocab-kind.ts` 明确区分 `word` 与 `phrase`；`sanitizeContextualPhrase` 负责过滤 AI 幻觉出的非句内词组。
- `ReaderPopover` 保存目标遵循当前激活标签（`dict` 存词，`ai` 语境命中真实词组时存词组）。
- 任何手动修改单词掌握状态（`new` / `learning` / `mastered`）的入口，必须与 `srsStage` / `nextReviewAt` 联动一致，避免「标了已掌握但复习页立刻弹出」的矛盾。

## 7. 阅读器布局与静态 CSS 约束
- 桌面端左侧统一为单栏 `[导航 | 目录 | 标注]`（支持右边缘拖拽调宽 `208px–400px`），左栏展开时顶栏隐藏重复的目录/标注图标（`lg:hidden`）。
- 桌面端右侧栏默认显示 `伴读`，仅在选中正文词句时切至 `词句`，清空选区自动回 `伴读`（纯状态机见 `src/lib/reader-panel.ts`）。
- **禁止拼接动态 Tailwind 前缀**（如 ``lg:${ts.muted}``）：Tailwind 静态扫描无法识别动态拼接类，必须写完整静态字面量类名。
- **Tailwind v4 分层约束**：`src/app/globals.css` 中的 `.apple-*` 组件类必须位于 `@layer components` 内，绝不可裸露在无层顶层覆盖 `@layer utilities`；所有可能承载图标+文字的按钮（含 `.apple-segmented > button`）必须具备 `display: inline-flex; align-items: center; justify-content: center;`。

## 8. 网页/HTML 安全与双语解析底线
- 所有外部网页与本地 HTML 经 `parse5` 转为纯数据段落，绝不把原始 HTML 写入 DOM；本地 HTML 严禁外链加载远程图片（防隐私探测）。
- `src/lib/media-blocks.ts` 的 `sanitizeImageCaption` 同时作用于提取期与渲染期，保证旧文章与新导入均不显示图片 URL/文件名图注。
- `src/lib/doc-meta.ts` 的 `extractDocToc` 需兼容双语书紧邻中英文标题去重（`collapseAdjacentBilingualTocPairs`）与从机械 15 页分组恢复真实章节标题，且正文双语段落保持原样不动。
