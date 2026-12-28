import test from "node:test";
import assert from "node:assert/strict";
import {
  detectArticleDomain,
  isFalsePositivePhraseInContext,
  resolveContextualGloss,
} from "../src/lib/contextual-gloss";

test("Phase 50: detectArticleDomain distinguishes business and academic articles from tech/general", () => {
  const biz = [
    "Founders should focus on retention and gross margin before raising venture equity.",
    "Building a durable moat keeps customer churn low and protects valuation.",
  ];
  assert.equal(detectArticleDomain(biz), "business");
  assert.equal(resolveContextualGloss("runway", "n. 跑道", "business"), "资金跑道；现金储备期");
  assert.equal(resolveContextualGloss("moat", "n. 护城河", "business"), "商业护城河");
  assert.equal(resolveContextualGloss("margin", "n. 边缘", "business"), "利润率；毛利");

  const acad = [
    "The researchers tested their empirical hypothesis across a longitudinal cohort.",
    "Qualitative interviews complemented the quantitative control group findings.",
  ];
  assert.equal(detectArticleDomain(acad), "academic");
  assert.equal(resolveContextualGloss("literature", "n. 文学", "academic"), "学术文献");
  assert.equal(resolveContextualGloss("cohort", "n. 步兵大队", "academic"), "研究队列；样本群");
  assert.equal(resolveContextualGloss("baseline", "n. 底线", "academic"), "基线；对照基准");
});

test("Phase 50: guards causative 'get it done/right' alongside 'make it + adj'", () => {
  const s = "We need a reliable workflow to get it done quickly.";
  const idx = s.indexOf("get it");
  assert.equal(isFalsePositivePhraseInContext("get it", s, idx, idx + 6), true);

  const real = "Did you get it?";
  const rIdx = real.indexOf("get it");
  assert.equal(isFalsePositivePhraseInContext("get it", real, rIdx, rIdx + 6), false);
});
