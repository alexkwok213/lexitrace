import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  detectArticleDomain,
  resolveContextualGloss,
  isFalsePositivePhraseInContext,
} from "../src/lib/contextual-gloss";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Phase 65: AI/systems technical contextual glosses resolve accurately in tech docs", () => {
  const techDoc =
    "Our LLM agent architecture monitors context window limits, flaky CI tests, and gradual canary rollout behind a feature flag to reduce tech debt in the repository.";
  const domain = detectArticleDomain([techDoc]);
  assert.equal(domain, "tech");

  const cases: Array<[string, string, string]> = [
    ["context window", "上下文窗口", "上下文窗口"],
    ["flaky", "不稳定", "偶发失败"],
    ["rollout", "渐进发布", "灰度发布"],
    ["canary", "金丝雀", "灰度"],
    ["feature flag", "特性开关", "功能开关"],
    ["tech debt", "技术债", "技术债"],
    ["cold start", "冷启动", "冷启动"],
    ["race condition", "竞态条件", "竞态"],
    ["backoff", "退避", "退避"],
    ["sharding", "分片", "分片"],
    ["deadlock", "死锁", "死锁"],
  ];

  for (const [term, keywordA, keywordB] of cases) {
    const res = resolveContextualGloss(term, "raw dictionary gloss", domain, techDoc);
    assert.ok(
      res && (res.includes(keywordA) || res.includes(keywordB)),
      `Expected contextual tech gloss for "${term}" to include "${keywordA}" or "${keywordB}", got: ${res}`
    );
  }
});

test("Phase 65: editorial idioms resolve cleanly in general prose", () => {
  const generalDoc = "We discussed the status quo and avoided searching for a silver bullet.";
  const statusQuo = resolveContextualGloss("status quo", "现状；原有状况（拉丁）", "general", generalDoc);
  const silverBullet = resolveContextualGloss("silver bullet", "银弹；银质子弹", "general", generalDoc);
  const tableStakes = resolveContextualGloss("table stakes", "赌桌赌注", "general", generalDoc);

  assert.ok(statusQuo.includes("现状"), `status quo gloss: ${statusQuo}`);
  assert.ok(silverBullet.includes("灵丹妙药") || silverBullet.includes("万能解"), `silver bullet gloss: ${silverBullet}`);
  assert.ok(tableStakes.includes("入场门槛") || tableStakes.includes("基本底线") || tableStakes.includes("基本门槛"), `table stakes gloss: ${tableStakes}`);
});

test("Phase 65: false-positive causative phrase guards cover keep it / put it / take it", () => {
  const check = (phrase: string, sentence: string) => {
    const start = sentence.toLowerCase().indexOf(phrase.toLowerCase());
    assert.ok(start >= 0, `phrase "${phrase}" must exist in "${sentence}"`);
    return isFalsePositivePhraseInContext(phrase, sentence, start, start + phrase.length);
  };

  assert.equal(check("keep it", "We try to keep it simple and easy to maintain."), true);
  assert.equal(check("put it", "To put it bluntly, the design does not scale."), true);
  assert.equal(check("take it", "You should take it seriously when latency spikes."), true);
  // Genuine standalone usage should not be filtered
  assert.equal(check("keep it", "If you find a spare badge, you can keep it."), false);
});

test("Phase 66–68 & 74: .apple-alert-error primitive defined with dark override and wired into views", () => {
  const css = readSrc("src/app/globals.css");
  assert.match(css, /\.apple-alert-error\s*\{/);
  assert.match(css, /\[data-dark="true"\]\s+\.apple-alert-error\s*\{/);

  for (const file of [
    "src/components/AccountView.tsx",
    "src/components/CloudSyncModal.tsx",
    "src/components/LibraryView.tsx",
    "src/components/SettingsModal.tsx",
  ]) {
    const src = readSrc(file);
    assert.ok(src.includes("apple-alert-error"), `${file} should use .apple-alert-error`);
    assert.ok(
      !src.includes("bg-red-50 text-red-600"),
      `${file} should not retain saturated bg-red-50 text-red-600 banners`
    );
  }

  const changesSrc = readSrc("src/components/ReaderChanges.tsx");
  assert.ok(changesSrc.includes("#64D2FF"), "ReaderChanges should have dark-safe accent");
  assert.ok(changesSrc.includes("#FF453A"), "ReaderChanges should have dark-safe destructive red");

  const speechSrc = readSrc("src/components/ReaderSpeech.tsx");
  assert.ok(speechSrc.includes("border-l-[#FF3B30]"), "ReaderSpeech should use hairline left-bar error alert");
  assert.ok(speechSrc.includes("tabular-nums"), "ReaderSpeech should use tabular-nums on speech rate");
});

test("Phase 69–73: tactile feedback, serif word cards, and focus rings across core views", () => {
  const confirmSrc = readSrc("src/components/ConfirmDialog.tsx");
  assert.ok(confirmSrc.includes("text-balance"));
  assert.ok(confirmSrc.includes("focus-visible:ring-[#FF3B30]/40"));

  const sidebarSrc = readSrc("src/components/Sidebar.tsx");
  assert.ok(sidebarSrc.includes("active:scale-[0.985]"));
  assert.ok(sidebarSrc.includes("focus-visible:ring-[#0071E3]/40"));

  const sentencesSrc = readSrc("src/components/SentencesView.tsx");
  assert.ok(sentencesSrc.includes("active:scale-[0.96]"));
  assert.ok(sentencesSrc.includes("tabular-nums"));

  const vocabSrc = readSrc("src/components/VocabView.tsx");
  assert.ok(vocabSrc.includes("bg-[#FF3B30]/10"));
  assert.ok(vocabSrc.includes("text-[#D70015]"));

  const historySrc = readSrc("src/components/StudyHistoryView.tsx");
  assert.ok(historySrc.includes("font-serif-reading font-medium text-[13.5px]"));
  assert.ok(historySrc.includes("font-serif-reading font-semibold text-[17px]"));

  const landingSrc = readSrc("src/components/LandingPage.tsx");
  assert.ok(landingSrc.includes("font-serif-reading text-[26px]"));
  assert.ok(landingSrc.includes("text-balance"));

  const searchSrc = readSrc("src/components/GlobalSearchModal.tsx");
  assert.ok(searchSrc.includes("focus-within:ring-[#0071E3]/20"));

  const readerSrc = readSrc("src/components/ReaderView.tsx");
  assert.ok(readerSrc.includes("focus-visible:ring-[#0071E3]/40"));
  assert.ok(readerSrc.includes("focus-within:ring-[#0071E3]/25"));
});
