import assert from "node:assert/strict";
import test from "node:test";
import {
  canReadHkoup,
  lookupHkoup,
  mediaType,
  readMedia,
  parseEdition,
  mergeOxfordWithBuiltin,
  buildLookupCandidateList,
} from "../src/lib/hkoup";
import { generateLookupCandidates } from "../src/lib/local-dictionary";

test("HKOUP is closed by default and only the verified owner matches", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(canReadHkoup(undefined, undefined), false);
  assert.equal(canReadHkoup(id, ""), false);
  assert.equal(canReadHkoup(undefined, id), false);
  assert.equal(canReadHkoup(id.replace(/1$/, "2"), id), false);
  assert.equal(canReadHkoup(id, id), true);
});

test("only dictionary media keys are accepted", () => {
  for (const key of ["../secret.jpg", "/tmp/img.png", "https://test.com/a.jpg", "x.js", "HKOUP-TAB.mdx", "a\\b.png", "x.mp3"]) {
    assert.equal(mediaType(key), null);
  }
  assert.equal(mediaType("oad/sc/fruit.jpg"), "image/jpeg");
  assert.equal(mediaType("audio/test__us_1-cafe.mp3"), "audio/mpeg");
});

test("extracts plain text without scripts, duplicate variants or example audio as headword audio", () => {
  const result = parseEdition(`<div class="t-def"><span class="t-eng">fly</span>
    <span class="t-chn"><span class="ebln-va">飞</span><span class="ebln-vb">飛</span></span></div>
    <span class="t-x"><span class="t-eng">Birds fly.</span><a href="sound://audio/fly.mp3">🔊</a>
    <script>throw 1</script></span><img src="https://evil.example/a.png">`);
  assert.equal(result.senses[0].zh, "飞");
  assert.equal(result.senses[0].examples[0].en, "Birds fly.");
  assert.equal(result.senses[0].examples[0].audio[0], "audio/fly.mp3");
  assert.deepEqual(result.audio, []);
  assert.deepEqual(result.images, []);
});

test("HKOUP MP3 reads real bilingual entries and media", { skip: !process.env.HKOUP_DIR }, () => {
  const apple = lookupHkoup(["apple"])!;
  assert.equal(apple.senses[0].zh, "苹果");
  assert.ok(apple.senses[0].examples[0].zh);
  assert.ok(apple.images.includes("fruit_misc.jpg"));
  assert.equal(readMedia(apple.images[0])?.subarray(0, 2).toString("hex"), "ffd8");
  assert.equal(apple.audio.length, 2);
  for (const audio of apple.audio) assert.ok(readMedia(audio)!.length > 500);
  const run = lookupHkoup(["run"])!;
  assert.ok(run.more && run.senses.length <= 4);
  assert.ok(run.senses[0].examples[0].audio.length);
  assert.ok(lookupHkoup(["run"], run.edition)!.senses.length > 10);
  assert.ok(lookupHkoup(["run"], "OBED")!.senses[0].zh);
  assert.ok(lookupHkoup(["take off"])!.senses[0].zh.includes("起飞"));
  assert.ok(lookupHkoup(["machine learning"])!.senses[0].zh.includes("机器学习"));
  assert.ok(lookupHkoup(["computer"])!.images.length);
  assert.ok(lookupHkoup(["apple"], "OCD")!.senses.length);
  assert.notEqual(lookupHkoup(["ill"])!.senses[0].en, "I shall");
  assert.notEqual(lookupHkoup(["were"])!.senses[0].en, "we are");
  assert.equal(lookupHkoup(["zzzzzzzzzzxyz"]), null);
  assert.equal(readMedia("../test.mp3"), null);

  const past = lookupHkoup(["past"])!;
  assert.equal(past.brPhonetic, "/pɑːst/");
  assert.equal(past.amPhonetic, "/pæst/");
  assert.ok(past.posSummary && past.posSummary.length > 0);
  assert.ok(run.senses.length <= 4 && run.senses.length >= 3);

  const algo = lookupHkoup(["algorithm"])!;
  assert.equal(algo.brPhonetic, "/ˈælɡərɪðəm/");
  assert.ok(algo.amPhonetic?.includes("ælɡərɪðəm"));

  const amEntry = lookupHkoup(buildLookupCandidateList("a.m.", ["a.m."]), "OALD10");
  assert.ok(amEntry && amEntry.senses.length > 0);

  // Finding #6: posSummary must contain POS tags only, never phrasal verbs or idioms
  assert.ok(
    !run.posSummary?.includes("run across") && !run.posSummary?.includes("run after"),
    `run posSummary must not include phrasal verbs, got: ${run.posSummary}`
  );
  const pastOald8 = lookupHkoup(["past"], "OALD8");
  assert.ok(
    !pastOald8?.posSummary?.includes("blast from"),
    `past OALD8 posSummary must not include idioms, got: ${pastOald8?.posSummary}`
  );

  // Finding #5: "3D" and "C++" must never degrade into single letters "D" or "C"
  const cands3d = buildLookupCandidateList("3D", []);
  assert.ok(!cands3d.includes("D") && !cands3d.includes("d"), `3D candidates leaked single letter: ${cands3d}`);
  const candsCpp = buildLookupCandidateList("C++", []);
  assert.ok(!candsCpp.includes("C") && !candsCpp.includes("c"), `C++ candidates leaked single letter: ${candsCpp}`);
  assert.equal(lookupHkoup(cands3d)?.word, "3-D");
  assert.equal(lookupHkoup(candsCpp), null);

  // Solid-vs-hyphenated compound fallback: "startup" -> "start-up", "tradeoff" -> "trade-off"
  const startup = lookupHkoup(["startup"], undefined, { full: true });
  assert.ok(startup && startup.word === "start-up" && startup.senses.length > 0, `expected start-up for startup, got ${startup?.word}`);
  const tradeoff = lookupHkoup(["tradeoff"], undefined, { full: true });
  assert.ok(tradeoff && tradeoff.word === "trade-off" && tradeoff.senses.length > 0, `expected trade-off for tradeoff, got ${tradeoff?.word}`);
  const rollout = lookupHkoup(["rollout"], undefined, { full: true });
  assert.ok(rollout && rollout.word === "roll-out" && rollout.senses.length > 0, `expected roll-out for rollout, got ${rollout?.word}`);

  // Adversarial audit regressions: @@@LINK=, hk-see-also, derivatives, short/mixed-case compounds, possessives
  assert.equal(lookupHkoup(["3D"])?.word, "3-D");
  assert.equal(lookupHkoup(["wifi"])?.word.toLowerCase(), "wi-fi");
  assert.equal(lookupHkoup(["xray"])?.word.toLowerCase(), "x-ray");
  assert.equal(lookupHkoup(["ebook"])?.word, "e-book");
  assert.equal(lookupHkoup(["adhoc"])?.word, "ad hoc");
  assert.equal(lookupHkoup(["scalability"])?.word, "scalable");
  assert.ok(lookupHkoup(["come up with"])?.senses.length);
  assert.ok(lookupHkoup(["on the other hand"])?.senses.length);
  assert.ok(lookupHkoup(["figure out"])?.senses.length);
  assert.ok(lookupHkoup(["bring to life"])?.senses.length);
  assert.ok(lookupHkoup(buildLookupCandidateList("team's"))?.senses.length);
  assert.ok(lookupHkoup(buildLookupCandidateList("What's"))?.senses.length);
});

test("parseEdition keeps idioms and phrasal verbs out of posSummary", () => {
  const html = `
    <span class="t-pos">verb</span>
    <div class="t-def"><span class="t-eng">move fast</span><span class="t-chn">跑</span></div>
    <span class="t-pv">run across sb</span>
    <div class="t-def"><span class="t-eng">meet by chance</span><span class="t-chn">偶遇</span></div>
    <span class="t-id">a blast from the past</span>
    <div class="t-def"><span class="t-eng">old memory</span><span class="t-chn">往事</span></div>
  `;
  const parsed = parseEdition(html, "OALD10", "run");
  assert.equal(parsed.posSummary, "verb");
});

test("parseEdition extracts nested UK/US IPA phonetics and deduplicated POS summary", () => {
  const html = `
    <span class="t-pron-g-blk">
      <span class="t-brelabel">BrE</span>
      <span class="t-phon-blk">/<span class="t-phon">ˌ<span class="ebln-dw">ɒntrəprə</span>ˈnɜː(r)</span>/</span>
    </span>
    <span class="t-pron-g-blk">
      <span class="t-namelabel">NAmE</span>
      <span class="t-phon-blk">/<span class="t-phon">ˌɑːntrəprəˈnɜːr</span>/</span>
    </span>
    <span class="t-pos">noun</span>
    <div class="t-def"><span class="t-eng">a person who starts a business</span><span class="t-chn">企业家</span></div>
    <div class="t-def"><span class="t-eng">founder</span><span class="t-chn">创业者</span></div>
    <span class="t-pos">adjective</span>
    <div class="t-def"><span class="t-eng">related to business</span><span class="t-chn">创业的</span></div>
  `;
  const parsed = parseEdition(html, "OALD10", "entrepreneur");
  assert.equal(parsed.brPhonetic, "/ˌɒntrəprəˈnɜː(r)/");
  assert.equal(parsed.amPhonetic, "/ˌɑːntrəprəˈnɜːr/");
  assert.equal(parsed.posSummary, "noun · adjective");
});

test("mergeOxfordWithBuiltin keeps Oxford meanings and phonetics over ECDICT while preserving metadata", () => {
  const merged = mergeOxfordWithBuiltin(
    "past",
    {
      word: "past",
      editions: ["OALD10", "OCD"],
      edition: "OALD10",
      audio: ["audio/past__gb_1.mp3"],
      images: [],
      senses: [{ en: "gone by in time", zh: "过去的", label: "adjective", examples: [] }],
      more: true,
      brPhonetic: "/pɑːst/",
      amPhonetic: "/pæst/",
      posSummary: "adjective",
    },
    {
      found: true,
      word: "past",
      matchedWord: "PAST_ECDICT",
      source: "builtin-ecdict",
      sourceLabel: "内置词典 · ECDICT",
      brPhonetic: "/pa:st/",
      chineseMeanings: ["ecdict-meaning"],
      oxford3000: true,
      collinsStars: 5,
      examTags: ["高考", "四级"],
      senses: [],
      rawText: "",
    }
  );
  assert.equal(merged.source, "hkoup");
  assert.equal(merged.matchedWord, "past");
  assert.deepEqual(merged.chineseMeanings, ["过去的"]);
  assert.equal(merged.brPhonetic, "/pɑːst/");
  assert.equal(merged.amPhonetic, "/pæst/");
  assert.equal(merged.posSummary, "adjective");
  assert.equal(merged.oxford3000, true);
  assert.equal(merged.collinsStars, 5);
  assert.deepEqual(merged.examTags, ["高考", "四级"]);
});

test("buildLookupCandidateList keeps raw punctuation/digit headwords first", () => {
  const list = buildLookupCandidateList("a.m.", ["a.m"]);
  assert.equal(list[0], "a.m.");
  const list3d = buildLookupCandidateList("3D", ["d"]);
  assert.equal(list3d[0], "3D");
});

test("generateLookupCandidates handles doubled consonants (-ing/-ed) and -ied/-ves inflections", () => {
  assert.ok(generateLookupCandidates("shipping").includes("ship"));
  assert.ok(generateLookupCandidates("shipped").includes("ship"));
  assert.ok(generateLookupCandidates("running").includes("run"));
  assert.ok(generateLookupCandidates("logging").includes("log"));
  assert.ok(generateLookupCandidates("committed").includes("commit"));
  assert.ok(generateLookupCandidates("studied").includes("study"));
  assert.ok(generateLookupCandidates("knives").includes("knife"));
});

test("parseEdition labels t-idm idioms, prefixes bundled sub-headwords, and skips symbolic POS", () => {
  const html = `
    <div class="entry t-entry">
      <span class="t-h-g"><span class="t-h">ship·ping</span><span class="t-pos">noun</span></span>
      <div class="t-def"><span class="t-eng">ships in general</span><span class="t-chn">船舶</span></div>
    </div>
    <div class="entry t-entry">
      <span class="t-hposbk"><span class="t-h">ship</span><span class="t-pos">noun</span></span>
      <div class="t-def"><span class="t-eng">a large boat</span><span class="t-chn">（大）船</span></div>
      <div class="t-idm-blk"><span class="t-idm">jump ˈship</span></div>
      <div class="t-def"><span class="t-eng">leave without permission</span><span class="t-chn">擅自离船</span></div>
    </div>
    <span class="t-p">=</span>
  `;
  const parsed = parseEdition(html, "OALD10", "shipping");
  assert.equal(parsed.senses[0].label, "noun");
  assert.equal(parsed.senses[1].label, "ship · noun");
  assert.equal(parsed.senses[2].label, "jump ˈship");
  assert.equal(parsed.posSummary, "noun");
});

test(
  "HKOUP extracts all editions regardless of id/data-tab order, preserves duplicate tabs, and links richer base lemmas",
  { skip: !process.env.HKOUP_DIR },
  () => {
    const shipping = lookupHkoup(
      buildLookupCandidateList("shipping", generateLookupCandidates("shipping")),
      undefined,
      { full: true }
    )!;
    assert.ok(shipping.editions.includes("OAD"), `shipping missing OAD: ${shipping.editions}`);
    assert.ok(shipping.editions.includes("OBED"), `shipping missing OBED: ${shipping.editions}`);
    assert.ok(shipping.editions.includes("OLT"), `shipping missing OLT: ${shipping.editions}`);
    assert.ok(
      shipping.senses.some((s) => s.label.includes("jump")),
      "shipping OALD10 should label jump ship idiom"
    );
    assert.ok(
      shipping.senses.some((s) => s.label === "ship · noun"),
      "shipping OALD10 should distinguish bundled ship noun senses"
    );
    assert.equal(shipping.relatedHeadword?.word, "ship");
    assert.ok(shipping.relatedHeadword?.editions.includes("OCD"));
    assert.ok(shipping.relatedHeadword?.editions.includes("OID"));
    assert.ok(shipping.relatedHeadword?.editions.includes("OPVD"));

    // Other previously dropped-tab entries
    const software = lookupHkoup(["software"], undefined, { full: true })!;
    assert.ok(software.editions.includes("OCD"), `software missing OCD: ${software.editions}`);
    const code = lookupHkoup(["code"], undefined, { full: true })!;
    assert.ok(code.editions.includes("OCD") && code.editions.includes("OLT"), `code editions: ${code.editions}`);
    const startup = lookupHkoup(["startup"], undefined, { full: true })!;
    assert.ok(startup.editions.includes("OBED") && startup.editions.includes("OPVD"), `start-up editions: ${startup.editions}`);

    // Pure inflection shells ("coding" -> "code", "startups" -> "start-up", "scaling" -> "scale")
    // auto-upgrade to their full base headword so users immediately get all companion volumes
    const coding = lookupHkoup(buildLookupCandidateList("coding", generateLookupCandidates("coding")), undefined, { full: true })!;
    assert.equal(coding.word, "code");
    assert.ok(coding.editions.includes("OCD") && coding.editions.includes("OBED"), `coding upgraded editions: ${coding.editions}`);

    const startups = lookupHkoup(buildLookupCandidateList("startups", generateLookupCandidates("startups")), undefined, { full: true })!;
    assert.equal(startups.word, "start-up");
    assert.ok(startups.editions.includes("OBED") && startups.editions.includes("OPVD"), `startups upgraded editions: ${startups.editions}`);

    // Duplicate trailing empty data-tab="OLT" on "running" must NOT wipe out real OLT senses
    const runningOlt = lookupHkoup(["running"], "OLT");
    assert.ok(runningOlt && runningOlt.senses.length > 5, `running OLT wiped out: ${runningOlt?.senses.length}`);
  }
);
