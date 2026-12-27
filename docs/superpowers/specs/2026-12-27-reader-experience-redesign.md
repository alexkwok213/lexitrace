# LexiTrace 阅读器体验重构与牛津词典浮窗设计方案

- **日期**：2026-12-27
- **项目**：`lexitrace`（`https://read.bigfamily-ai.cn`）
- **状态**：已批准（进入实施阶段）

---

## 1. 背景与目标（Intent & Why）

牛津英汉双解词典（HKOUP MP3）已部署上线并完成权限隔离，但真实使用暴露出两个层面的系统性问题：

1. **牛津词典在现有浮窗内难以顺畅使用**：浮窗高度锁死在 `430px`，上下固定工具区占去 ~250px，留给词典正文的滚动区仅剩 ~170px；词典切换使用丑陋的原生 `<select>`；机器朗读与牛津真人发音重复且相互干扰；后端存在 `...builtin` 覆盖牛津释义、未提取牛津英美 IPA 音标、加入单词本未读取牛津数据等真实 Bug。
2. **阅读器交互模型分裂且互相遮挡**：阅读器内并存 4 套互不协调的浮层/卡片（查词浮窗 `popup`、标色浮动栏 `editingHlId`、无关闭按钮的段下灰色卡片 `expandedInPara`、点击生词弹出的底部抽屉 `vocabDrawerOpen`），以及 2 套割裂的批注编辑器与 2 套互斥的句子收藏路径，导致给词标色后无法再查词、工具栏正面糊住段下卡片、下划线在单词中段断裂、层级互相遮挡等问题。

本次重构以**单一统一浮窗 + 方案 1 紧凑宽敞牛津排版 + 全面清理冗余与已知 Bug** 为目标，让阅读、查词、标色、批注、加生词本、朗读形成一套直觉一致的体验。

### Goals
- **交互唯一化**：正文任意位置（未标词、已标色词、已标色长句中的单词、已入生词本的词、拖拽选区）均统一通过**唯一主浮窗**完成查词、标色、批注、AI 语境/讲解与加入单词本。
- **牛津查词体验升级**：宽敞滚动区（正文区扩大至 2.5 倍以上）、可横滑胶囊标签一键切换各本牛津词典、词头固定展示牛津英/美音标与真人发音、按词性分组排版、隐藏冗余 ECDICT 折叠块、修复牛津保存与数据覆盖 Bug。
- **彻底消除遮挡与渲染瑕疵**：取消正文内粘滞的段下灰色展开卡片；修复下划线断裂（`ex` / `periment`）、z-index 层级陷阱、动态高度溢出、朗读双轨叠音、自定义纸色杀死全局动画、引用块保留 `> ` 等所有已审计缺陷。
- **可控模块化**：从 4,973 行的 `ReaderView.tsx` 中拆出独立、可单测的渲染片段合并模块与统一浮窗组件。

### Non-Goals
- 不变更 Supabase 数据库表结构与既有 `HighlightItem` / `DocumentMeta.highlightMarks` / `WordCard` 存储格式（完全向后兼容已有云端与本地数据）。
- 不新增侧边固定词典抽屉模式（方案 2/3 留作未来可选扩展）。
- 不调整 HKOUP 服务端 owner-only（`HKOUP_OWNER_ID`）鉴权策略与 `MemoryMax=800M` 限制。

### Anti-Goals
- 绝不再出现两块浮层/卡片同时打开互相遮挡（如工具栏盖住段下卡片、浮窗盖住 `Aa` 菜单）。
- 绝不再因为用户给词或句子标了颜色，就剥夺该词/句内单词的点查词典能力。
- 绝不向非 owner 访客/账号泄露任何牛津词条或媒体资源。

---

## 2. 约束条件（Constraints）

- **数据兼容**：现有 `highlights`（`type: "word" | "sentence"`）、`doc.meta.highlightMarks`、`vocab`（`WordCard`）字段保持兼容，老标注无需迁移即可正常渲染与编辑。
- **性能与内存**：HKOUP 解析仅在现有 `parse5` 流程内增加音标提取，不引入额外依赖或显著增加常驻内存（继续稳定远低于 `800M`）。
- **测试验证**：核心纯函数（牛津音标与词条提取、片段合并与词边界回退、保存生词数据拼装）全部补齐 `node:test` 单元测试，上线前通过全量测试与生产构建。

---

## 3. 备选方案与用户已拍板决策（Approaches & Decisions）

### 浮窗形态备选
- **方案 1（已采纳）：紧凑宽敞浮窗 + 胶囊切词典** — 保留原地查词节奏，压缩上下冗余栏、拉高浮窗，用横向胶囊替代 `<select>`，词头内嵌真人发音。
- **方案 2（未采纳）**：极简浮窗 + 右侧滑出词典抽屉（交互跨度较大，留待后续需要时叠加）。
- **方案 3（未采纳）**：取消浮窗改固定侧栏（视线跳转成本高，窄屏/移动端不友好）。

### 推进步幅备选
- **路线 A（已采纳）：一次性重构阅读器交互核心** — 同步完成方案 1 牛津浮窗、合并 4 套浮层为唯一主浮窗、移除段下卡片、合并批注编辑器、修复所有已审计 Bug 并做必要组件拆分。
- **路线 B（未采纳）**：分两阶段先改局部再重构（会延长新旧交互割裂期）。

### 用户明确拍板的关键交互
1. **命中牛津时隐藏前端 ECDICT 折叠块**（后端静默保留供访客与牛津未收录词兜底）。
2. **彻底取消正文里的段下灰色展开卡片（`expandedInPara`）**：标色、批注、AI 解析统一在浮窗与左侧「标注」栏查看；含批注的标注仅在片段末尾显示一枚极轻的批注角标，点击打开浮窗查看/编辑。
3. **点击「标了色的长句子」里的某个单词时**：直接弹出该**单词的词典浮窗**，同时浮窗顶部提供一条轻量提示条一键切换到编辑该覆盖句子的标色/批注/删除。

---

## 4. 详细架构设计

### 4.1 统一交互状态机（4 套浮层合并为 1 套 `ReaderPopover`）

废弃独立浮动条 `editingHlId` / `editingAnchor` / `editingMenuPos` / `noteEditorOpen`、废弃正文段下 `expandedInPara` 卡片、废弃 `ReaderChanges` 中的 `mode: "comment"` 弹窗，全部收敛到统一的 `SelectionPopupState` + `ReaderPopover`：

#### 正文交互分派矩阵

| 用户动作 | 打开界面 | 初始 Tab | 关联的标注上下文 |
|---|---|---|---|
| 点击未标注单词 | `ReaderPopover` (`mode: "word"`) | `词典` | 无（点顶部笔刷即可直接标色） |
| 点击已入单词本的单词（`.vocab-underline`） | `ReaderPopover` (`mode: "word"`) | `词典` | 底部主按钮显示「已在单词本 · 记录此语境」；若该词同时有彩色标记则同步绑定 `activeHighlightId` |
| 点击单独标色的单词（高亮范围即该词） | `ReaderPopover` (`mode: "word"`) | `词典` | `activeHighlightId` = 该词高亮；顶部展开紧凑标记条，支持一键换色、改线型、写批注、删标注 |
| 点击标色长句中的某个单词 | `ReaderPopover` (`mode: "word"`) | `词典` | `coveringHighlightId` = 所属长句高亮；顶部显示紧凑上下文条（色点 + 节选前 16 字 +「编辑此句标注」一键切至该句模式） |
| 点击标色长句的非单词区域 / 句末批注角标 / 左侧「标注」栏跳转 | `ReaderPopover` (`mode: "sentence"`) | 若有批注默认展开批注编辑区；主内容为 `语境` / `讲解` | `activeHighlightId` = 该句高亮；顶部直接展开紧凑标记条（换色/改线型/批注/删除） |
| 拖拽选区（`<= 3` 词且 `<= 32` 字） | `ReaderPopover` (`mode: "word"`) | `词典` | 若选区精确匹配已有高亮则自动绑定 `activeHighlightId`；微幅手抖（单字以内或跨越半词且点击意图明显）自动做词边界保护 |
| 拖拽选区（长句） | `ReaderPopover` (`mode: "sentence"`) | `语境` | 同上 |
| 点击底栏「生词 N」按钮 | 底部生词抽屉 `vocabDrawerOpen` | — | 仅用于通览全文生词与复习，不再由正文点击劫持打开 |

#### 唯一批注与句子保存模型
- **统一命名为「批注」**（消除“评论”与“批注”混用）。
- 在 `ReaderPopover` 内提供一个紧凑的折叠式批注区（textarea + 保存/清空按钮 + 快捷 `Cmd/Ctrl+Enter` 保存，关闭浮窗前若草稿有改动自动保存；允许清空为空字符串删除批注）。
- **合并保存路径并修复 `src/app/app/page.tsx` 的 `handleCreateStyledHighlight` 契约**（以下为我方工程决策，欢迎审批时调整）：
  - 扩展 `handleCreateStyledHighlight(payload, mark?: HighlightMark | null)`：
    - `mark === undefined`：**保留原有颜色/线型不变**（修复原先传 `null` 会把已有颜色删掉的缺陷），且新增支持 `explainNote?: string` 字段；
    - `mark = { style, color }`：新增或更新彩色划线标记；
    - `mark === null`：显式保存为无色收藏句（兼容 `SentencesView` 里的「收藏句子」分类）或清除颜色。
  - **不同入口的写入规则**：
    - 在浮窗点击笔刷颜色/线型：写入 `{ style, color }`，并**自动附带当前已生成的 `translation`/`grammarNote`/`explainNote`**，且**不再强制关闭浮窗**（方便标色后继续看词典或顺手写批注）。
    - 对未标色的词/句直接填写批注并保存：自动套用用户当前活跃笔刷 `{ style: brushStyle, color: brushColor }`，保证正文可见标注与句末批注角标；对已标色/已收藏项写批注则传 `mark: undefined` 保持原样式不变。
    - 在句子模式对未标色选区直接点底部「收藏句子」：以 `mark: null` 收藏（保留浅蓝底线，与 `SentencesView`「收藏句子」Tab 完全兼容）。
    - 当选区已绑定 `activeHighlightId` 时，在浮窗内触发 AI `语境` 或 `讲解` 完成后**自动以 `mark: undefined` 写回该高亮**，绝不丢弃用户等待生成的 AI 解析，底部按钮呈现已保存状态。
  - 删除标注统一走带 8 秒撤销条的删除函数，且**移除冗余的第二次 `onUpdateHighlightMark(..., null)` 调用**（`handleDeleteHighlight` 已原子清理 `highlightMarks`，消除双重云同步）。
  - 保留 `ReaderChanges` 仅用于 `mode: "edit"`（编辑原文）与 `mode: "history"`（版本历史）。

---

### 4.2 方案 1 宽敞紧凑浮窗与牛津词典排版（`ReaderPopover` + `OxfordEntryPanel`）

#### 浮窗尺寸与结构
- **尺寸**：桌面端 `width: min(432px, calc(100vw - 24px))`，`max-height: min(560px, calc(100vh - 96px))`（避让顶部 52px header 与底部 52px footer）。
- **顶部固定区大幅瘦身**（从 4 层 ~250px 压缩到 2 层 ~124px，正文可滚动区域从 ~170px 扩大至 **~370–400px**）：
  1. **顶行（38px，可拖拽）**：左侧分段 Tab（`词典` / `语境` / `讲解`，句子模式为 `语境` / `讲解`）+ 右侧紧凑图标组（`笔刷/标记` 切换展开标色条、`批注` 切换展开批注框、`编辑原文`、`从这里读`、`关闭 X`）。
  2. **按需展开的紧凑标记条（34px）**：当点击了已标色词/句、或主动点顶行「笔刷」图标时展开单行：6 色圆点 + 分隔线 + 4 线型按钮 +（已有标记时显示）删除标记图标。
  3. **覆盖句上下文轻条（28px，仅点击标色长句内的单词时出现）**：显示所属长句的颜色圆点与「已标色句 · 编辑标注 / 写批注」快捷切换按钮。
  4. **词头区（紧凑 44–52px）**：
     - 左侧：词头（17px semibold）+ 同一行或紧贴下方展示 **英 `/.../` + 美 `/.../`** IPA 音标（优先取牛津自带音标，缺失再由 ECDICT 补全）及简明词性标签。
     - 右侧：命中牛津且有真人录音时，**直接放牛津真人「英」「美」发音按钮**，不再显示重复的浏览器机器喇叭；仅在无牛津音频时显示单个系统朗读按钮。
- **中间滚动正文区（`flex-1 min-h-0 overflow-y-auto popup-scroll`）**：
  - **词典切换胶囊栏**（仅 `editions.length > 1` 时显示）：横向可滑动圆角胶囊条，显示简洁中文书名（`高阶10` / `高阶9` / `高阶8` / `美式` / `商务` / `搭配` / `习语` / `同义词` / `短语`），选中态蓝底白字，彻底替换原生 `<select>`。
  - **按词性分组的释义排版**：将连续相同 `label`（词性/短语小标题）的释义归入同一组标题下（例如 `noun` / `adjective` 顶部独立小徽章），避免每条释义前重复印 `ADJECTIVE`；中文义加粗清晰、英文义适度降灰；例句带左侧细蓝线与紧凑英/美例句发音按钮。
  - **默认展示条数优化**：默认初始展示最多 **4 条核心释义**（每条最多 1–2 条例句）+ 首张插图（点击原地放大/灯箱）；超出时提供「展开全部 N 条释义」按钮。
  - **隐藏 ECDICT 折叠块**：命中 `oxford` 时界面不再渲染 `▸ 内置词典 · ECDICT`；仅未命中牛津时展示内置词典卡片。
  - **数据同步回调**：`OxfordEntryPanel` 暴露 `onEntryChange(entry: OxfordEntry)`，用户在浮窗内切换牛津版本（如切到商务英语或习语）或展开完整释义时，实时同步回 `ReaderPopover` / `ReaderView`：
    - 词头区的音标与英/美真人发音按钮随当前版本同步更新；
    - 点击「加入单词本」保存当前所看版本的释义、词性与音标。
- **底部固定操作区（50px）**：
  - 单词模式：`加入单词本`（或 `已在单词本 · 记录此语境`）主按钮 + `提问` 次按钮；若未生成 AI 语境，右侧或正文底部保留轻入口 `本句语境 →`。
  - 句子模式：`收藏/已标色`（或更新语境）+ `提问`。

#### 浮窗定位与生命周期修复
- 在 `popupRef` 上挂 **`ResizeObserver`**，异步加载牛津词条、切换版本、展开全部释义、展开标色/批注条或加载插图导致高度变化时，自动重算 `clampedTop`（留出顶栏 56px 与底栏 60px 安全边距），绝不盖住底部播放器或溢出屏幕。
- 统一拖拽边距与渲染边距为 `12px`，消除边缘 4px 跳动；使用实测 `popupRef.current.offsetWidth` 而非硬编码 `368`。
- 滚动防孤儿化：未手动拖拽时，滚动正文位移超过 `120px` 自动收起浮窗（用户手动拖过位置则保持固定，方便对照多段查词）。

---

### 4.3 HKOUP 后端与词典数据 Bug 修复

1. **[src/lib/hkoup.ts](file:///Users/johnkwok/Downloads/work/ai%20knowledge/lexitrace/src/lib/hkoup.ts)**：
   - 扩展 `OxfordEntry` 增加 `brPhonetic?: string`、`amPhonetic?: string`、`posSummary?: string`。
   - 在 `parseEdition` 中通过 `parse5` 遍历 `t-pron-g-blk` / `t-pron-g`：识别 `t-brelabel`（英）与 `t-namelabel`（美），用 `plain()` 提取 `t-phon` 完整文本（正确处理 `algorithm` / `entrepreneur` 内含重音子标签的情况），标准化为 `/.../`。
   - 汇总不重复词性生成 `posSummary`（如 `n. / adj. / prep.` 或去重后的词性标签）。
   - 调整初始默认裁剪阈值（最多 4 条释义、每条最多 1 条例句，`more` 反映是否存在更多释义/例句/插图）。
2. **[src/app/api/dictionary/route.ts](file:///Users/johnkwok/Downloads/work/ai%20knowledge/lexitrace/src/app/api/dictionary/route.ts)**：
   - **修复展开顺序 Bug**：将 `...builtin` 移到牛津字段**之前**，仅当牛津自身缺少 `brPhonetic` / `amPhonetic` / `posSummary` 时由 `builtin` 补齐；保留 `builtin` 的 `oxford3000` / `collinsStars` / `examTags` 元标签（可在浮窗内以极淡标签按需展示或供词卡保存）。
   - **修复 `edition` 查词清洗 Bug**：传入 `edition` 参数（或查询词头本身）时，将原始 `word` 放进候选队列首位，不再用 `/^[^A-Za-z-]+|[^A-Za-z-]+$/g` 粗暴截断 `3D`、`a.m.`、`C++` 等词头。
3. **`ReaderView` 查词与保存生词修复**：
   - `handleSaveAsWord` 优先读取当前活跃的 `OxfordEntry`（优先 `senses` 的 `zh`，无 `zh` 则回退 `en`），以及 `oxford.brPhonetic`/`amPhonetic` 与 `posSummary`；若用户处于 AI 短语 Tab（`activeCardTab === "phrase"`），调用 `resolveHighlightSpan` 计算短语真实偏移量再保存，并修复 `popupAlreadyInVocab` 对短语的判断。
   - `runLocalDictLookup` 增加 `if (!res.ok) throw ...` 校验，避免把错误响应伪装成“未收录”。
   - `runAILookup` 与 `runAIExplain` 引入请求序号/选区一致性守卫（`reqKey` 匹配当前 `popup`），彻底消除快速切词时的竞态覆盖。

---

### 4.4 正文渲染、下划线断裂与视觉一致性修复

1. **独立的片段分层算法（新增纯模块 `src/lib/paragraph-spans.ts`，配套单元测试）**：
   - 将一个段落的渲染拆成清晰的两层数据，而非把所有高亮混作一锅硬切点：
     - **Layer 1（句子/标记层，`sentence` highlights）**：控制背景底色、直线/波浪/删除线、以及标记末尾的极简批注角标。
     - **Layer 2（单词层，`word` highlights + `.tap-word` / `.looked-up-word`）**：**始终嵌套渲染在标记层内部**！不再因为某个词已入单词本就把外层句子的底色挖洞，也不再因为某句话标了色就禁用句内单词的点查能力。
   - 处理 `inlineStyles`（加粗/斜体）时，若样式边界恰好落在英文词中间，保留单词完整性不劈开查词 token。
2. **修复 `anchors.ts` 无词边界劈词 Bug（[src/lib/anchors.ts](file:///Users/johnkwok/Downloads/work/ai%20knowledge/lexitrace/src/lib/anchors.ts)）**：
   - `resolveHighlightSpan` 回退搜索时，若 `needle` 首尾为英文字母/数字，强制校验匹配位置前后非 `[A-Za-z0-9]`（词边界），避免 `ex` / `in` / `an` 命中 `experiment` 内部把词劈成两半。
3. **修复拖拽半词选区**：
   - `handleParagraphMouseUp` 检测到极短误触或明显落在单个英文词内部的残片选区（例如用户本想点击 `experiment` 但鼠标手抖拖了 `ex`）时：若选区 `<= 2` 字符且两侧都是字母，自动归为点击该完整单词（或忽略 1 字符抖动），避免生成碎词高亮。
4. **修复下划线视觉断裂与 CSS 缺陷（[src/app/globals.css](file:///Users/johnkwok/Downloads/work/ai%20knowledge/lexitrace/src/app/globals.css) & [highlight-marks.ts](file:///Users/johnkwok/Downloads/work/ai%20knowledge/lexitrace/src/lib/highlight-marks.ts)）**：
   - 给 `.vocab-underline`、`.sentence-underline`、`.looked-up-word` 及 `wavy` / `underline` 统一加 `text-decoration-skip-ink: none`，彻底消除字母 `p/g/y/q` 下延部切断下划线的问题。
   - `underline` 笔刷与 `wavy` 统一使用 `text-decoration` 体系（`text-underline-offset: 4px; text-decoration-thickness: 2px; text-decoration-skip-ink: none`），保证跨行与字形基线一致。
   - 移除 `.lexi-custom-paper * { transition-property: none !important }` 的全局动画灭杀，仅保留容器自身无闪烁切换背景色。
   - 修复深色模式下 `.popup-scroll` 滚动条颜色（适配浅/深色 `color-scheme` 或 CSS 变量）及深色 `<select><option>` 对比度。
   - 渲染引用块（`isQuote`）时剥离字面 `"> "` 前缀（同时相应校准段落内偏移基准，避免标注偏移错位！——具体实现需注意：`para` 原文若保留 `"> "`，则在 DOM 渲染时把前 2 字符隐藏或通过 offset 偏移 `prefixLen = 2` 计算，保证 `startOffset`/`endOffset` 仍然严格对齐 `activeDoc.paragraphs[idx]` 原串，零数据破坏！）。
   - 修复 Callout 卡片 `.reader-action` 窄屏被裁剪问题（改为靠内边距自适应偏移）。

---

### 4.5 音频引擎协调、层级与周边冗余清理

1. **音频双引擎协调**（以下为我方工程决策，兼顾浏览器 `speechSynthesis` 单队列限制）：
   - **点击牛津真人 MP3 发音（独立 HTML5 `Audio`）时**：若文章正在朗读（`status === "playing"`），调用 `pauseForClip()` 将文章朗读置为 `paused` 保留当前精确进度，播完单词/例句后**保持暂停不自动续播**（避免用户在看词典或连点多条例句时文章突然插播），等用户手动点底栏播放键即从原处无损继续。
   - **点击 `speakOnce` 系统朗读（与文章共用全局 `window.speechSynthesis` 单队列）时**：由于暂停 `speechSynthesis` 会阻塞队列导致 `speakOnce` 静音，改为先记录当前句起点 checkpoint `(paragraphIndex, sentenceStartOffset)` 并取消当前 utterance、将状态置为 `paused`（带 `resumeCheckpoint`），再朗读该词/例句；用户点击继续播放时，从 `resumeCheckpoint`（当前句开头）无缝续读。
   - **反向互斥**：用户在底栏点击开始/继续文章朗读时，自动回调 `stopOxfordAudio()` 停止正在播放的牛津 MP3，彻底杜绝双轨叠音。
2. **彻底修复 Z-Index 叠层与点击外部关闭冲突**：
   - 将 `showAppearanceMenu`（`Aa` 菜单）和 `showReaderTools`（窄屏 `...` 菜单）从 `<header z-20>` 中移出到外层容器定位（或提升为 `fixed` 脱离 `<header>` stacking context），赋予统一分层阶梯：
     - `header / footer`: `z-20`
     - `vocabDrawer` / 移动端左侧目录遮罩: `z-30`
     - `Aa` 菜单 / `...` 菜单 / `ReaderPopover`: `z-40`（三者互斥，打开其一自动关闭其余）
     - `deletedUndo` 撤销条: `z-45`（且点击页面其他非撤销按钮区域不再立刻销毁撤销条，只由 8 秒计时器或手动 X 关闭）
     - `lightboxImage`: `z-50`
     - `toast`: `z-[60]`（在 `<dialog>` 内需要提示错误时优先在 dialog 内联 `role="alert"` 展示，避免被 Top Layer 遮盖）
   - 合并全局 `Escape` 监听为单一优先级处理器：每次按 `Esc` 只关闭最顶层一个面板（`lightboxImage` -> `action dialog` -> `ReaderPopover` -> `showAppearanceMenu/showReaderTools` -> `vocabDrawerOpen`）。
   - 修复拖拽选区后点击顶栏/底栏/侧栏空白无法关闭浮窗的 Bug。
3. **外观菜单、侧边栏与讲解模式清理**：
   - `Aa` 外观菜单：合并冗余主题与纸色（保留 4 个常用预设 + 精简纸张色卡/自定义色，去掉重影），修复图例颜色与实际渲染一致；将 `tapLookupEnabled` 与 `showMarks` 持久化至 `localStorage`，且关闭 `tapLookupEnabled` 不再顺手隐藏 `.looked-up-word` 点线。
   - 左侧「标注」栏：修复 `commentsOnly` 与 `markColorFilter` 筛选互不对称及计数条漏算 `commentsOnly` 的 Bug；跳转定位并打开浮窗不再用易撞车的 `setTimeout(520)`，改为滚动结束后打开浮窗。
   - 窄屏工具下拉菜单 `showReaderTools` 补回 `ExternalLink`（打开原文）。
   - `guide`（讲解）模式：不再在段下重复渲染收藏句（文末汇总已展示）；点「回原文定位 ↑」时同步切回 `original` 模式并定位打开统一浮窗。

---

## 5. 模块拆分边界（供实施规划）

为降低 4,973 行 `ReaderView.tsx` 的维护风险，本次重构拆出 3 个边界清晰的模块：
1. `src/lib/paragraph-spans.ts`（新建）：纯函数处理段落两层片段合并（sentence marks + inline styles + word tokens + vocab underlines），直接可由 `node:test` 覆盖边界测试。
2. `src/components/ReaderPopover.tsx`（新建）：承载统一浮窗全部 UI 与定位（顶行工具栏、紧凑标记条、覆盖句提示条、批注编辑区、词头与牛津真人发音、词典/语境/讲解内容、底栏操作与 `ResizeObserver` 定位）。
3. `src/components/OxfordEntryPanel.tsx`（升级）：横向胶囊词典切换、按词性分组释义、插图点击放大、`onEntryChange` 回调与音频互斥接口。
4. `src/lib/hkoup.ts` & `src/app/api/dictionary/route.ts` & `src/lib/anchors.ts`：后端解析、音标提取、展开顺序与词边界回退修复。
5. `src/components/ReaderView.tsx` & `src/app/app/page.tsx` & `src/components/ReaderSpeech.tsx` & `src/components/ReaderChanges.tsx` & `src/app/globals.css`：扩展 `handleCreateStyledHighlight` 支持 `mark?: HighlightMark | null` 与 `explainNote`、接入统一组件、删除冗余浮层/段下卡片/重复批注弹窗、修复音频 checkpoint 与样式缺陷。

---

## 6. 留给实施阶段的工程细节

- `ReaderPopover` 内标色条与批注区的精确动效、Tailwind 间距微调与深色主题色值细节。
- `paragraph-spans.ts` 针对 Markdown 链接/加粗/斜体与引用前缀 `> ` 偏移映射的具体数据结构。
- 单元测试用例编写与上线前在本地 + 阿里云候补环境的回归清单。
