# LexiTrace 实战踩坑档案（Lessons Learned）

> 按时间倒序沉淀 Codex 与 Gemini 在本项目中真实踩过并彻底解决的工程坑。每个新窗口遇到类似问题先查本档案，禁止重复踩坑。
>
> **新增条目模板**：`### [日期 / 版本] 标题` → 现象 / 根因 / 铁律 / 验证与文件。

---

### [2027-01-02 / v1.20.0] 构建后仍显示旧界面
- 现象：本地独立服务的 BUILD_ID 已更新，浏览器仍加载旧的讲解侧栏。
- 根因：复用运行目录时遗留了上一版本的 Next.js 路由缓存。
- 铁律：每次发布使用新目录，仅复用依赖未变的 Linux node_modules。
- 验证：对照 /app HTML 引用的 JS 文件与本次构建产物，再用浏览器检查段落讲解和窄屏布局。

### [2027-01-02 / v1.19.0] 论文原页、标注与云同步
- **现象** 论文精读时作者信息混排，公式拆段，表格上标消失。旧记录只有段落，换设备后无法还原原页。
- **根因** 文字重排无法表达全部空间关系。以前的正文缓存不含原件，图像桶也不接收 PDF。
- **铁律** 原版直接渲染原件，文字层映射到原有段落偏移。保留精读和讲解。在确认保存正文后再同步原件，云端按账号隔离，缺块时可重试。
- **验证与文件** `tests/pdf-cloud.test.ts` 与 `tests/pdf-position.test.ts` 覆盖中断恢复及定位。临时账号实测 11 页论文在独立浏览器自动取回，SHA-256 相同，旧下划线保留。另一账号读取被拒，分章删除至最后一份引用后清理成功。

### [2026-12-28 / Phase 22] 云端敏感字段零停机静态加密 (`enc:v1:`) & 多标签静默同步防覆盖
- **现象**：① 用户 AI API Key 明文存储在 Supabase 表中，但直接切换全量密文会破坏旧数据或本地无密钥开发环境；② 同账号在浏览器打开多个标签页时，A 标签保存后 B 标签不会感知，继续编辑容易触发静默丢弃或旧快照覆盖。
- **根因**：① 缺少带版本前缀且可优雅降级的对称加密层；② 仅依赖 `visibilitychange` 15s 节流拉取，缺少同源跨标签实时通知与未保存写保护。
- **铁律**：① 服务端加密存储敏感凭据统一使用 `secret-crypto.ts`（AES-256-GCM + `enc:v1:` 前缀），读取时无前缀透明兼容旧明文、无环境变量密钥时本地优雅透传；② 云端确认保存后通过 `BroadcastChannel("lexitrace-sync-v1")` 通知同源其他标签在无待写状态时静默拉取，且 `PUT /api/state` 返回 `ignoredStaleDocIds` 时自动触发一次静默回拉，`pendingSnapshotRef` 非空时通过 `beforeunload` 阻止误关页丢数据。
- **验证与文件**：见 `src/lib/secret-crypto.ts`、`src/lib/app-storage-helpers.ts`、`src/app/app/page.tsx`、`src/lib/supabase/ai-profiles.ts`、`src/lib/supabase/knowledge.ts`、`tests/phase22-hardening.test.ts`。

### [2026-12-28 / Phase 21] `window.open(..., "noopener")` 恒返回 `null` 破坏打印弹窗 & 同源 SVG 沙箱隔离
- **现象**：① `openPrintableHtmlWindow` 调用 `window.open("", "_blank", "noopener,noreferrer")` 后立即判断 `if (!win)`，在现代浏览器中必然触发降级下载而非打开打印预览；② `/api/assets/[...segments]` 直接以 `image/svg+xml` 内联返回用户上传的 SVG，存在同源脚本执行风险；③ API 路由在 `request.json()` 前缺少 `Content-Length` 与限流拦截。
- **根因**：① 按 HTML 规范，带 `noopener` 特性调用 `window.open` 时浏览器必须返回 `null`（即使窗口已打开），导致无法向新窗口写入打印 HTML；② 未对 SVG 资源附加沙箱 CSP 与附件下载头；③ 限流与请求体上限未前置到解析之前。
- **铁律**：① 需要 `document.write()` 写入内容的新窗口必须调用 `window.open("", "_blank")` 后再手动置 `win.opener = null`，严禁传入 `"noopener"` 特性；② 同源代理返回 SVG 时必须附加 `Content-Security-Policy: default-src 'none'; sandbox` 与 `Content-Disposition: attachment`；③ 高开销接口（AI / 抓取 / 剪藏）必须在 `request.json()` 之前做 `Content-Length` 上限检查与 `checkRateLimit` 滑动窗口限流。
- **验证与文件**：见 `src/lib/knowledge-export.ts`、`src/lib/rate-limit.ts`、`src/app/api/assets/[...segments]/route.ts`、`src/app/api/ai/route.ts`、`src/app/api/ai/stream/route.ts`、`src/app/api/clip/route.ts`、`src/app/api/import-url/route.ts`、`tests/security-hardening.test.ts`。

### [2026-12-28 / Phase 17] 深色主题下 `hover:bg-black/*` 与 `.apple-segmented` 失效、原生 `number`/`search` 控件错位
- **现象**：① 阅读器切换暗夜主题后，顶栏/侧栏 33 处 `hover:bg-black/5` 悬停反馈彻底消失，且外观面板 `[小|标准|大|特大]` 与移动端 `[目录|标注]` 分段控件底色发白刺眼；② `<input type="number">` 在窄页码跳转框内弹出浏览器原生上下微调箭头挤偏居中数字，`<input type="search">` 在 Safari/Chrome 出现不统一的原生清除按钮；③ 窄工具栏中文 `.apple-btn` 可能折成两行。
- **根因**：设计系统只在浅色背景下定义了 `.apple-segmented` 与组件内硬编码的 `hover:bg-black/*`，且未在全局重置原生 `number`/`search` 控件装饰与按钮换行策略。
- **铁律**：① 深/浅双主题容器（如 `ReaderView`）内的交互悬停态统一使用 `hover:bg-current/[0.07]`（按钮）或 `hover:bg-current/[0.06]`（列表行），禁止写死 `hover:bg-black/*`；② `.apple-segmented` 的暗色态统一在 `globals.css` 用 `[data-dark="true"] .apple-segmented` 管理，禁止在组件里写临时覆盖 hack；③ 全站 `<input type="number">` 隐藏原生 spin 箭头、`<input type="search">` 隐藏原生 cancel 按钮，`.apple-btn*` 默认 `white-space: nowrap`。
- **验证与文件**：见 `src/app/globals.css`、`src/components/ReaderView.tsx`、`src/components/LibraryView.tsx`、`src/components/ConceptsNotesView.tsx`、`src/components/SentencesView.tsx`、`src/components/StudyHistoryView.tsx`、`src/components/ReaderSpeech.tsx`、`src/components/ReaderChanges.tsx`。

### [2026-12-28 / Phase 16] 原生 `<select>` 箭头贴边错位与 `!px-*` 覆盖右侧留白
- **现象**：文库顶部筛选栏（`全部来源`、`全部分类`、`导入时间`）及其他页面原生 `<select>` 的下拉箭头紧贴右边框，且部分紧挨的圆角、高度与排序按钮比例不统一。
- **根因**：① `globals.css` 中的 `.apple-input` 未对 `select` 重置 `appearance: none` 并提供自定义 SVG 箭头与 `padding-right`；② 组件内联使用 `!px-*`（如 `VocabView` 的 `!px-2`、`LibraryView` 移动端的 `max-sm:[&>select]:!px-1.5`）会同时覆写右侧留白，导致文字与箭头重叠。
- **铁律**：① 全站所有 `<select>` 必须使用 `apple-input` 或 `apple-select`（由 `globals.css` 统一提供 `appearance: none`、SVG 箭头及 `[data-dark="true"]` 深色适配）；② 调整 `<select>` 水平内边距时严禁使用 `!px-*`，必须分别指定 `!pl-*` 与 `!pr-7`（或更大）以保留箭头安全区。
- **验证与文件**：见 `src/app/globals.css`、`src/components/LibraryView.tsx`、`src/components/VocabView.tsx`、`src/components/SentencesView.tsx`、`src/components/ConceptsNotesView.tsx`、`src/components/ReaderView.tsx`、`src/components/ReaderSpeech.tsx`。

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
