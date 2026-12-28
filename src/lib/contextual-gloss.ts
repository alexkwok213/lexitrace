export type ArticleDomain = "tech" | "business" | "academic" | "general";

const TECH_SIGNAL_PATTERNS: RegExp[] = [
  /\brepository\b|\brepositories\b|\bmonorepo\b|\bcodebase\b/i,
  /\bgithub\b|\bgitlab\b|\bgit\b|\bpull request\b|\bcommit\b/i,
  /\bapi\b|\bsdk\b|\bcli\b|\bjson\b|\byaml\b|\bhttp\b|\bsql\b/i,
  /\bllm\b|\bagent\b|\bagents\b|\bprompt\b|\bprompts\b|\bcodex\b|\bclaude\b|\bopenai\b|\bgemini\b/i,
  /\bsoftware\b|\bengineer\b|\bengineers\b|\bengineering\b|\bdeveloper\b|\bdevelopers\b/i,
  /\bframework\b|\bframeworks\b|\bruntime\b|\bcompiler\b|\bdebugger\b|\bdebug\b|\brefactor\b/i,
  /\bdeploy\b|\bdeployment\b|\bkubernetes\b|\bdocker\b|\bcontainer\b|\bserver\b|\bbackend\b|\bfrontend\b/i,
  /\bdatabase\b|\bschema\b|\bpipeline\b|\bworkflow\b|\btelemetry\b|\bobservability\b/i,
  /\bdocumentation\b|\bmarkdown\b|\btypescript\b|\bjavascript\b|\bpython\b|\brust\b|\bgolang\b/i,
  /\barchitecture\b|\babstraction\b|\bartifact\b|\bsandbox\b|\bbenchmark\b|\binference\b|\btoken\b/i,
  /\bdistillation\b|\bquantization\b|\breranking\b|\bagentic\b|\borchestrator\b|\blatency\b|\bthroughput\b|\bembedding\b/i,
  /\btransformer\b|\brlhf\b|\blora\b|\btokenizer\b|\bkv cache\b|\bsystem prompt\b/i,
];

const BUSINESS_SIGNAL_PATTERNS: RegExp[] = [
  /\brevenue\b|\bprofit\b|\bmargin\b|\bebitda\b|\bvaluation\b|\bequity\b/i,
  /\binvestor\b|\binvestors\b|\bventure\b|\bfounder\b|\bfounders\b|\bstartup\b/i,
  /\bmarket share\b|\bmoat\b|\bcustomer\b|\bretention\b|\bchurn\b|\btraction\b/i,
  /\bportfolio\b|\bdividend\b|\byield\b|\bhedge\b|\barbitrage\b|\bliquidation\b/i,
  /\bstakeholder\b|\bquarterly\b|\bfiscal\b|\bacquisition\b|\bipo\b|\bmonetize\b/i,
  /\bpricing\b|\bsubscription\b|\benterprise\b|\bgrowth\b|\brunway\b|\bburn rate\b/i,
  /\barr\b|\bmrr\b|\bcap table\b|\bterm sheet\b|\bliquidity\b|\bunit economics\b|\bmacro\b/i,
  /\bcapex\b|\bopex\b|\bcac\b|\bltv\b|\bguidance\b|\btake rate\b/i,
];

const ACADEMIC_SIGNAL_PATTERNS: RegExp[] = [
  /\bhypothesis\b|\bhypotheses\b|\bempirical\b|\bmethodology\b|\blongitudinal\b/i,
  /\bcorrelation\b|\bcorrelate\b|\bsignificant\b|\bp-value\b|\bregression\b|\bcohort\b/i,
  /\bpeer-reviewed\b|\bcitation\b|\bdissertation\b|\bmonograph\b|\bparadigm\b/i,
  /\bqualitative\b|\bquantitative\b|\bcontrol group\b|\bconfounding\b|\bmeta-analysis\b/i,
  /\bresearchers\b|\bscholars\b|\buniversity\b|\bjournal\b|\bexperiment\b|\bfindings\b/i,
  /\bnull hypothesis\b|\bliterature review\b|\bconfounder\b|\boutlier\b|\breplicable\b|\bextrapolate\b/i,
  /\bablation\b|\bbayesian\b|\btaxonomy\b|\bcorroborate\b|\bspurious\b/i,
];

/**
 * Infers the primary domain of an English article slice so polysemous words and
 * phrasal verbs resolve to accurate in-context Chinese glosses rather than archaic
 * dictionary head-senses (e.g. repository -> "代码仓库" instead of "贮藏所").
 */
export function detectArticleDomain(paragraphs: string[]): ArticleDomain {
  const sample = paragraphs
    .filter(Boolean)
    .slice(0, 40)
    .join("\n")
    .slice(0, 12000);
  if (!sample) return "general";

  const countHits = (patterns: RegExp[]) => {
    let hits = 0;
    for (const re of patterns) {
      if (re.test(sample)) hits += 1;
    }
    return hits;
  };

  const techHits = countHits(TECH_SIGNAL_PATTERNS);
  const businessHits = countHits(BUSINESS_SIGNAL_PATTERNS);
  const academicHits = countHits(ACADEMIC_SIGNAL_PATTERNS);

  const best = Math.max(techHits, businessHits, academicHits);
  if (best < 2) return "general";
  if (techHits === best) return "tech";
  if (businessHits === best) return "business";
  return "academic";
}

/**
 * Curated tech / AI / software engineering gloss overrides for high-frequency
 * polysemous words & phrases where general dictionaries pick archaic or misleading first senses.
 */
const TECH_CONTEXT_GLOSSES: Record<string, string> = {
  repository: "代码仓库；仓库",
  repositories: "代码仓库；仓库",
  documentation: "技术文档；文档",
  validate: "验证；校验",
  validation: "验证；校验",
  "live in": "位于；存放在",
  "lives in": "位于；存放在",
  "lived in": "位于；存放在",
  "living in": "位于；存放在",
  "knowledge base": "知识库",
  codebase: "代码库",
  harness: "测试/驾驭框架",
  agent: "智能体",
  agents: "智能体",
  prompt: "提示词",
  prompting: "提示词设计",
  context: "上下文",
  token: "词元；令牌",
  tokens: "词元；令牌",
  pipeline: "流水线；管线",
  architecture: "架构",
  abstraction: "抽象层",
  artifact: "产物；构建物",
  artifacts: "产物；构建物",
  deploy: "部署",
  deployment: "部署",
  runtime: "运行时",
  schema: "数据结构；模式",
  commit: "提交记录",
  branch: "分支",
  merge: "合并",
  patch: "补丁",
  debug: "调试",
  debugging: "调试",
  refactor: "重构",
  refactoring: "重构",
  benchmark: "基准测试",
  sandbox: "沙箱环境",
  latency: "延迟",
  throughput: "吞吐量",
  inference: "模型推理",
  orchestrate: "编排；调度",
  orchestration: "编排；调度",
  primitive: "原语；基础构件",
  primitives: "原语；基础构件",
  heuristic: "启发式方法",
  heuristics: "启发式规则",
  deterministic: "确定性的",
  idempotent: "幂等的",
  observability: "可观测性",
  telemetry: "遥测数据",
  boilerplate: "样板代码",
  scaffold: "脚手架",
  scaffolding: "脚手架",
  invariant: "不变量；约束条件",
  invariants: "不变量；约束条件",
  legible: "清晰易读的",
  legibility: "可读性；清晰度",
  enforceable: "可强制执行的",
  enforce: "强制执行",
  container: "容器",
  cluster: "集群",
  endpoint: "接口端点",
  middleware: "中间件",
  dependency: "依赖项",
  dependencies: "依赖项",
  regression: "回归问题",
  migration: "迁移",
  provision: "资源配置",
  deprecate: "弃用",
  deprecated: "已弃用",
  instance: "实例",
  payload: "数据载荷",
  webhook: "网络钩子",
  daemon: "守护进程",
  thread: "线程",
  socket: "套接字",
  cache: "缓存",
  compile: "编译",
  execute: "执行",
  iterate: "迭代",
  iteration: "迭代",
  prototype: "原型",
  workflow: "工作流",
  guardrail: "安全护栏；约束",
  guardrails: "安全护栏；约束",
  grounding: "事实锚定",
  hallucinate: "产生幻觉",
  hallucination: "模型幻觉",
  "fine-tune": "微调",
  embedding: "向量嵌入",
  embeddings: "向量嵌入",
  linter: "代码检查工具",
  tooling: "工具链",
  monorepo: "单体代码库",
  microservice: "微服务",
  specification: "技术规范",
  "pull request": "拉取请求 (PR)",
  "end-to-end": "端到端",
  "out of the box": "开箱即用",
  "under the hood": "底层原理",
  "first-class": "原生一等支持",
  "edge case": "边界情况",
  "trade-off": "权衡取舍",
  bottleneck: "瓶颈",
  surface: "浮现；暴露",
  friction: "阻力；摩擦成本",
  signal: "有效信号",
  ship: "发布上线",
  shipping: "发布上线",
  instrument: "埋点监控",
  instrumentation: "埋点监控",
  propagate: "传播；透传",
  serialize: "序列化",
  deserialize: "反序列化",
  concurrency: "并发",
  asynchronous: "异步的",
  synchronous: "同步的",
  "context window": "上下文窗口",
  "zero-shot": "零样本",
  "few-shot": "少样本",
  eval: "模型评测",
  evals: "模型评测集",
  rollout: "灰度发布；上线推送",
  backlog: "待办积压",
  roadmap: "产品路线图",
  drift: "偏移；漂移",
  stale: "过期失效的",
  flaky: "不稳定的；偶发失败的",
  overhead: "系统开销",
  footprint: "资源占用",
  graceful: "优雅降级的",
  resilient: "有韧性的；容错的",
  ergonomic: "顺手易用的",
  idiomatic: "地道的；符合惯例的",
  opinionated: "有明确范式约束的",
  composable: "可组合的",
  immutable: "不可变的",
  ephemeral: "临时的；阅后即焚的",
  throttle: "限流；节流",
  debounce: "防抖",
  backoff: "退避重试",
  sharding: "分片",
  partition: "分区",
  quorum: "法定人数；多数共识",
  consensus: "共识机制",
  deadlock: "死锁",
  "race condition": "竞态条件",
  "memory leak": "内存泄漏",
  "cold start": "冷启动",
  "hot reload": "热重载",
  "dry run": "试运行；空跑演练",
  "smoke test": "冒烟测试",
  canary: "金丝雀发布",
  "feature flag": "功能开关",
  "tech debt": "技术债",
  alignment: "模型对齐",
  "fine-tuning": "模型微调",
  distillation: "模型蒸馏",
  quantization: "模型量化",
  retrieval: "检索召回",
  rerank: "重排精排",
  reranking: "重排精排",
  orchestrator: "编排调度器",
  multimodal: "多模态的",
  reasoning: "链式推理",
  agentic: "智能体驱动的",
  toolcall: "工具调用",
  "tool use": "工具调用",
  "function calling": "函数调用",
  "prompt injection": "提示词注入",
  rag: "检索增强生成 (RAG)",
  "agent loop": "智能体循环",
  checkpoint: "检查点；状态快照",
  backpressure: "背压控制",
  idempotency: "幂等性",
  "circuit breaker": "熔断器",
  "rate limit": "限流；速率限制",
  hydration: "水合（前端注水）",
  streaming: "流式传输",
  "side effect": "副作用",
  monotonic: "单调递增的",
  determinism: "确定性",
  "context rot": "上下文腐化",
  compaction: "上下文压缩",
  subagent: "子智能体",
  "tool call": "工具调用",
  "prompt caching": "提示词缓存",
  "speculative decoding": "推测解码",
  attention: "注意力机制",
  transformer: "Transformer 架构",
  "kv cache": "键值缓存 (KV Cache)",
  lora: "低秩微调 (LoRA)",
  rlhf: "人类反馈强化学习 (RLHF)",
  "synthetic data": "合成数据",
  "vector db": "向量数据库",
  tokenizer: "分词器",
  "system prompt": "系统提示词",
  "structured output": "结构化输出",
  "chain of thought": "思维链 (CoT)",
  "tool schema": "工具参数模式",
  "context engineering": "上下文工程",
  sandboxed: "沙箱隔离的",
  "token budget": "词元预算",
};

/**
 * Curated business / finance / strategy contextual glosses.
 */
const BUSINESS_CONTEXT_GLOSSES: Record<string, string> = {
  leverage: "杠杆；借力放大",
  margin: "利润率；毛利",
  margins: "利润率；毛利",
  equity: "股权；股东权益",
  runway: "资金跑道；现金储备期",
  "burn rate": "资金消耗速率",
  moat: "商业护城河",
  traction: "市场增长势头",
  retention: "用户留存率",
  churn: "客户流失率",
  valuation: "估值",
  liquidation: "清算",
  portfolio: "投资组合；产品矩阵",
  benchmark: "行业基准",
  scalability: "可扩展性",
  pitch: "路演；商业推介",
  stakeholder: "利益相关方",
  stakeholders: "利益相关方",
  incentive: "激励机制",
  incentives: "激励机制",
  dividend: "股息；红利",
  yield: "收益率",
  hedge: "对冲风险",
  exposure: "风险敞口",
  arbitrage: "套利",
  compound: "复利增长",
  capitalize: "抓住机会；资本化",
  monetize: "商业变现",
  monetization: "商业变现",
  acquisition: "收购；获客",
  overhead: "运营开销",
  bottleneck: "瓶颈",
  "trade-off": "权衡取舍",
  "bottom line": "净利润；核心底线",
  "top line": "营业收入",
  "cap table": "股权结构表",
  "term sheet": "投资条款清单",
  "unit economics": "单位经济模型",
  liquidity: "流动性；变现能力",
  dilute: "稀释股权",
  dilution: "股权稀释",
  vesting: "股权归属期",
  cadence: "运营节奏",
  headwind: "逆风；不利因素",
  tailwind: "顺风；利好趋势",
  "net retention": "净收入留存率 (NDR)",
  "gross margin": "毛利率",
  "payback period": "回本周期",
  cohort: "同期群；用户队列",
  "go-to-market": "市场进入策略 (GTM)",
  pmf: "产品市场契合度 (PMF)",
  "pricing power": "定价权",
  "operating leverage": "经营杠杆",
  "free cash flow": "自由现金流",
  "switching cost": "迁移成本；转换成本",
  multiple: "估值倍数",
  guidance: "业绩指引",
  capex: "资本支出 (CapEx)",
  opex: "运营支出 (OpEx)",
  arr: "年度经常性收入 (ARR)",
  mrr: "月度经常性收入 (MRR)",
  cac: "获客成本 (CAC)",
  ltv: "客户生命周期价值 (LTV)",
  ebitda: "息税折旧摊销前利润",
  "take rate": "抽佣率；平台分成比",
};

/**
 * Curated academic / scientific research contextual glosses.
 */
const ACADEMIC_CONTEXT_GLOSSES: Record<string, string> = {
  hypothesis: "假设；假说",
  hypotheses: "假设；假说",
  empirical: "实证的；经验性的",
  methodology: "研究方法论",
  correlate: "相关；关联",
  correlation: "相关性",
  paradigm: "研究范式",
  citation: "引文；引用",
  rigorous: "严谨的",
  cohort: "研究队列；样本群",
  baseline: "基线；对照基准",
  confound: "混杂干扰",
  confounding: "混杂因素",
  confounder: "混杂变量",
  "control group": "对照组",
  literature: "学术文献",
  "literature review": "文献综述",
  "null hypothesis": "零假设",
  "p-value": "p 值（显著性概率）",
  outlier: "异常值；离群点",
  replicable: "可复现的",
  extrapolate: "外推；推断",
  dissertation: "学位论文",
  qualitative: "定性的",
  quantitative: "定量的",
  longitudinal: "纵向追踪的",
  variable: "变量",
  significance: "统计显著性",
  replicate: "复现（实验）",
  replication: "实验复现",
  ablation: "消融实验",
  "inductive bias": "归纳偏置",
  generalization: "泛化能力",
  overfitting: "过拟合",
  causality: "因果关系",
  bayesian: "贝叶斯（方法）",
  prior: "先验分布",
  posterior: "后验分布",
  taxonomy: "分类体系",
  heuristic: "启发式方法",
  corroborate: "佐证；证实",
  nuance: "细微差别；微妙之处",
  caveat: "限定条件；警示说明",
  salient: "显著的；突出的",
  spurious: "伪相关的；虚假的",
  conflate: "混为一谈；混淆",
  tenuous: "站不住脚的；薄弱的",
  ubiquitous: "无处不在的",
  parsimonious: "简约的（模型）",
  orthogonal: "正交的；互不相关的",
};

/**
 * General modern Chinese gloss polish for high-frequency phrases whose raw
 * dictionary definitions are verbose, truncated, or unnaturally worded.
 */
const GENERAL_CLEAN_GLOSSES: Record<string, string> = {
  "end up": "最终；结果成了",
  "ended up": "最终；结果成了",
  "end up with": "最终落得；结果得到",
  "rather than": "而不是",
  "instead of": "代替；而不是",
  "for example": "例如",
  "for instance": "例如",
  "knowledge base": "知识库",
  "in practice": "在实践中；实际上",
  "in turn": "进而；反过来",
  "as well as": "以及",
  "in terms of": "在……方面；就……而言",
  "at scale": "大规模地",
  "by default": "默认情况下",
  "by design": "刻意如此；设计使然",
  "first principles": "第一性原理",
  "double down": "加倍投入；坚持下去",
  "lean into": "顺势投入；积极拥抱",
  "fall short": "未达预期；有所欠缺",
  "rule of thumb": "经验法则",
  "in hindsight": "事后看来",
  "on the fly": "动态地；即时处理",
  "from scratch": "从零开始",
  "at odds with": "与……相冲突",
  "take for granted": "视作理所当然",
  "in the long run": "从长远来看",
  "on balance": "总体而言；权衡之下",
  "bear in mind": "牢记；考虑到",
  "carry out": "执行；实施",
  "figure out": "弄清楚；想出办法",
  "point out": "指出",
  "roll out": "逐步推出；全面铺开",
  "scale up": "扩大规模",
  "wind up": "最终落得；收尾",
  "boil down to": "归结为",
  "come down to": "归根结底在于",
  "make sense": "合理；说得通",
  "pay off": "奏效；获得回报",
  "set up": "建立；配置",
  "stand out": "脱颖而出；显眼",
  "trade off": "权衡取舍",
  "work out": "解决；奏效；算出",
  "status quo": "现状",
  "up front": "预先；提前",
  "by and large": "总体来说；大体上",
  "par for the course": "意料之中；司空见惯",
  "silver bullet": "万能银弹；灵丹妙药",
  "table stakes": "入场门槛；基本要求",
  "north star": "北极星指标；核心方向",
  "low-hanging fruit": "易得成果；唾手可得的改进",
  "diminishing returns": "边际效益递减",
  "at first glance": "乍一看；初看之下",
  "by extension": "推而广之；由此延伸",
  "all things considered": "综合来看；总而言之",
  "in its own right": "凭自身实力；本身就",
  "at face value": "按字面意思；流于表面",
  "second nature": "第二天性；习以为常",
  "across the board": "全面地；普遍地",
  "to be sure": "诚然；不可否认",
  "case in point": "恰当的例证",
  "in short order": "很快；迅速地",
};

const NON_RESIDENTIAL_LIVE_IN_OBJECTS =
  /\b(?:repository|repositories|repo|codebase|database|memory|cloud|browser|folder|directory|file|files|doc|docs|documentation|cache|cluster|container|server|disk|git|github|prompt|context|workspace|system|pipeline)\b/i;

/**
 * Strips POS prefixes, dictionary domain tags, and verbose parenthetical
 * explanations so short margin glosses read like crisp Apple Books notes.
 */
export function cleanShortChineseGloss(raw: string): string {
  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return "";

  let cleaned = firstLine
    .replace(/\u3000/g, " ")
    .replace(/^(?:\d+[.)、]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/, "")
    .replace(/^(?:[a-z]+\.\s*)+/i, "")
    .replace(/^(?:[\[【(（〈《][^\]】)）〉》]{1,10}[\]】)）〉》]\s*)+/, "")
    .replace(/\s*[\[【〈][^\]】〉]{1,8}[\]】〉]\s*/g, " ")
    .replace(/(?:\.{3,}|…+)$/, "")
    .trim();

  const beforeFullParen = cleaned.replace(/\s*[（(][^）)]*[）)]\s*$/g, "").trim();
  if (beforeFullParen.length >= 2) {
    cleaned = beforeFullParen;
  }
  const unclosedIdx = cleaned.search(/[（(]/);
  if (unclosedIdx >= 2 && !/[）)]/.test(cleaned.slice(unclosedIdx))) {
    cleaned = cleaned.slice(0, unclosedIdx).trim();
  }
  cleaned = cleaned.replace(/(?:\.{3,}|…+)$/, "").trim();

  const seen = new Set<string>();
  const clauses = cleaned
    .split(/[；;，,]/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part || seen.has(part)) return false;
      seen.add(part);
      return true;
    });
  if (clauses.length === 0) return cleaned.slice(0, 16);

  let result = clauses[0];
  if (result.length <= 3 && clauses.length > 1 && result.length + clauses[1].length + 1 <= 12) {
    result = `${result}；${clauses[1]}`;
  }
  return result.slice(0, 18);
}

/**
 * Resolves the most accurate, concise Chinese gloss for a word or phrase given
 * the article domain and optional surrounding sentence/paragraph context.
 */
export const GLOSS_REVISION = "2026.12.28-p115";

export type GlossConfidence = "domain" | "general" | "fallback";

export function resolveContextualGlossWithMeta(
  term: string,
  rawGloss: string,
  domain: ArticleDomain = "general",
  contextText?: string
): {
  gloss: string;
  overridden: boolean;
  domain: ArticleDomain;
  confidence: GlossConfidence;
  shouldEscalateToAI: boolean;
} {
  const key = term.trim().toLowerCase().replace(/\s+/g, " ");
  if (key) {
    if (domain === "tech" && TECH_CONTEXT_GLOSSES[key]) {
      return {
        gloss: TECH_CONTEXT_GLOSSES[key],
        overridden: true,
        domain: "tech",
        confidence: "domain",
        shouldEscalateToAI: false,
      };
    }
    if (domain === "business" && BUSINESS_CONTEXT_GLOSSES[key]) {
      return {
        gloss: BUSINESS_CONTEXT_GLOSSES[key],
        overridden: true,
        domain: "business",
        confidence: "domain",
        shouldEscalateToAI: false,
      };
    }
    if (domain === "academic" && ACADEMIC_CONTEXT_GLOSSES[key]) {
      return {
        gloss: ACADEMIC_CONTEXT_GLOSSES[key],
        overridden: true,
        domain: "academic",
        confidence: "domain",
        shouldEscalateToAI: false,
      };
    }
    if (
      (key === "live in" || key === "lives in" || key === "lived in" || key === "living in") &&
      contextText &&
      NON_RESIDENTIAL_LIVE_IN_OBJECTS.test(contextText)
    ) {
      return {
        gloss: "位于；存放在",
        overridden: true,
        domain,
        confidence: "domain",
        shouldEscalateToAI: false,
      };
    }
    if (GENERAL_CLEAN_GLOSSES[key]) {
      return {
        gloss: GENERAL_CLEAN_GLOSSES[key],
        overridden: true,
        domain: "general",
        confidence: "general",
        shouldEscalateToAI: false,
      };
    }
  }
  const cleaned = cleanShortChineseGloss(rawGloss);
  return {
    gloss: cleaned,
    overridden: false,
    domain,
    confidence: "fallback",
    shouldEscalateToAI: !cleaned || cleaned.length > 24,
  };
}

export function resolveContextualGloss(
  term: string,
  rawGloss: string,
  domain: ArticleDomain = "general",
  contextText?: string
): string {
  return resolveContextualGlossWithMeta(term, rawGloss, domain, contextText).gloss;
}

const CAUSATIVE_IT_FOLLOWERS =
  /^\s+(?:both\s+|much\s+|more\s+|less\s+|so\s+|very\s+|too\s+|quite\s+|really\s+|increasingly\s+)?(?:easy|easier|hard|harder|difficult|possible|impossible|clear|clearer|legible|enforceable|simple|simpler|better|worse|faster|slower|safer|safe|tempting|obvious|accessible|available|reliable|usable|useful|work|happen|feel|look|seem|sound|appear|stand|run|scale|fit|tricky|explicit|visible|predictable|repeatable|maintainable|debuggable|testable|done|right|wrong|ready|working|running|clean|short|brief|light|fresh|open|closed|moving|going|together|apart|seriously|lightly|further|simply|bluntly|differently|mildly|succinctly)\b/i;

/**
 * Rejects context-mismatched idiom hijacks, such as "make it easy / legible / work"
 * being misclassified as the idiom "make it" ("获得成功"), "get it done / right"
 * as "get it" ("明白"), or "keep it simple / put it bluntly / take it seriously".
 */
export function isFalsePositivePhraseInContext(
  phraseLemma: string,
  paragraph: string,
  _start: number,
  end: number
): boolean {
  const key = phraseLemma.trim().toLowerCase().replace(/\s+/g, " ");
  if (
    key === "make it" ||
    key === "get it" ||
    key === "keep it" ||
    key === "put it" ||
    key === "take it" ||
    key === "find it" ||
    key === "leave it" ||
    key === "give it" ||
    key === "see it" ||
    key === "call it" ||
    key === "work it" ||
    key === "play it"
  ) {
    const after = paragraph.slice(end, Math.min(paragraph.length, end + 48));
    if (CAUSATIVE_IT_FOLLOWERS.test(after) || /^\s+a\s+(?:try|shot|go|chance|rest|break)\b/i.test(after)) {
      return true;
    }
  }
  return false;
}
