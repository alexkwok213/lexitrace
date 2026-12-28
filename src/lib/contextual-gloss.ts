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
];

const BUSINESS_SIGNAL_PATTERNS: RegExp[] = [
  /\brevenue\b|\bprofit\b|\bmargin\b|\bebitda\b|\bvaluation\b|\bequity\b/i,
  /\binvestor\b|\binvestors\b|\bventure\b|\bfounder\b|\bfounders\b|\bstartup\b/i,
  /\bmarket share\b|\bmoat\b|\bcustomer\b|\bretention\b|\bchurn\b|\btraction\b/i,
  /\bportfolio\b|\bdividend\b|\byield\b|\bhedge\b|\barbitrage\b|\bliquidation\b/i,
  /\bstakeholder\b|\bquarterly\b|\bfiscal\b|\bacquisition\b|\bipo\b|\bmonetize\b/i,
  /\bpricing\b|\bsubscription\b|\benterprise\b|\bgrowth\b|\brunway\b|\bburn rate\b/i,
];

const ACADEMIC_SIGNAL_PATTERNS: RegExp[] = [
  /\bhypothesis\b|\bhypotheses\b|\bempirical\b|\bmethodology\b|\blongitudinal\b/i,
  /\bcorrelation\b|\bcorrelate\b|\bsignificant\b|\bp-value\b|\bregression\b|\bcohort\b/i,
  /\bpeer-reviewed\b|\bcitation\b|\bdissertation\b|\bmonograph\b|\bparadigm\b/i,
  /\bqualitative\b|\bquantitative\b|\bcontrol group\b|\bconfounding\b|\bmeta-analysis\b/i,
  /\bresearchers\b|\bscholars\b|\buniversity\b|\bjournal\b|\bexperiment\b|\bfindings\b/i,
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
  "control group": "对照组",
  literature: "学术文献",
  dissertation: "学位论文",
  qualitative: "定性的",
  quantitative: "定量的",
  longitudinal: "纵向追踪的",
  variable: "变量",
  significance: "统计显著性",
  replicate: "复现（实验）",
  replication: "实验复现",
};

/**
 * General modern Chinese gloss polish for high-frequency phrases whose raw
 * dictionary definitions are verbose, truncated, or unnaturally worded.
 */
const GENERAL_CLEAN_GLOSSES: Record<string, string> = {
  "end up": "最终；结果成了",
  "ended up": "最终；结果成了",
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
    .replace(/^(?:[a-z]+\.\s*)+/i, "")
    .replace(/^(?:[\[【(（][^\]】)）]{1,10}[\]】)）]\s*)+/, "")
    .trim();

  const beforeFullParen = cleaned.replace(/\s*[（(][^）)]*[）)]\s*$/g, "").trim();
  if (beforeFullParen.length >= 2) {
    cleaned = beforeFullParen;
  }
  const unclosedIdx = cleaned.search(/[（(]/);
  if (unclosedIdx >= 2 && !/[）)]/.test(cleaned.slice(unclosedIdx))) {
    cleaned = cleaned.slice(0, unclosedIdx).trim();
  }

  const clauses = cleaned
    .split(/[；;，,]/)
    .map((part) => part.trim())
    .filter(Boolean);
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
export function resolveContextualGloss(
  term: string,
  rawGloss: string,
  domain: ArticleDomain = "general",
  contextText?: string
): string {
  const key = term.trim().toLowerCase().replace(/\s+/g, " ");
  if (key) {
    if (domain === "tech" && TECH_CONTEXT_GLOSSES[key]) {
      return TECH_CONTEXT_GLOSSES[key];
    }
    if (domain === "business" && BUSINESS_CONTEXT_GLOSSES[key]) {
      return BUSINESS_CONTEXT_GLOSSES[key];
    }
    if (domain === "academic" && ACADEMIC_CONTEXT_GLOSSES[key]) {
      return ACADEMIC_CONTEXT_GLOSSES[key];
    }
    if (
      (key === "live in" || key === "lives in" || key === "lived in" || key === "living in") &&
      contextText &&
      NON_RESIDENTIAL_LIVE_IN_OBJECTS.test(contextText)
    ) {
      return "位于；存放在";
    }
    if (GENERAL_CLEAN_GLOSSES[key]) {
      return GENERAL_CLEAN_GLOSSES[key];
    }
  }
  return cleanShortChineseGloss(rawGloss);
}

const CAUSATIVE_IT_FOLLOWERS =
  /^\s+(?:both\s+|much\s+|more\s+|less\s+|so\s+|very\s+|too\s+|quite\s+|really\s+|increasingly\s+)?(?:easy|easier|hard|harder|difficult|possible|impossible|clear|clearer|legible|enforceable|simple|simpler|better|worse|faster|slower|safer|safe|tempting|obvious|accessible|available|reliable|usable|useful|work|happen|feel|look|seem|sound|appear|stand|run|scale|fit|tricky|explicit|visible|predictable|repeatable|maintainable|debuggable|testable|done|right|wrong|ready|working|running)\b/i;

/**
 * Rejects context-mismatched idiom hijacks, such as "make it easy / legible / work"
 * being misclassified as the idiom "make it" ("获得成功"), or "get it done / right"
 * being misclassified as "get it" ("明白").
 */
export function isFalsePositivePhraseInContext(
  phraseLemma: string,
  paragraph: string,
  _start: number,
  end: number
): boolean {
  const key = phraseLemma.trim().toLowerCase().replace(/\s+/g, " ");
  if (key === "make it" || key === "get it") {
    const after = paragraph.slice(end, Math.min(paragraph.length, end + 48));
    if (CAUSATIVE_IT_FOLLOWERS.test(after)) {
      return true;
    }
  }
  return false;
}
