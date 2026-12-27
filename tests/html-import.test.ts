import test from "node:test";
import assert from "node:assert/strict";
import { parseHtmlArticle, decodePage } from "../src/lib/html-import";
import { sanitizeDocumentMeta, extractDocToc } from "../src/lib/doc-meta";
import { parseImageParagraph, sanitizeImageCaption } from "../src/lib/media-blocks";

test("an article preserves short and repeated paragraphs, headings and nested style offsets", () => {
  const doc = parseHtmlArticle(`<title>Site</title><meta name="author" content="Lin">
    <meta content="Notes &amp; Ideas" property="og:title"><nav>Menu</nav>
    <main><article><header><h1>Notes &amp; Ideas</h1></header>
    <h2>One</h2><p>Short.</p><p>Short.</p><p>  The <strong>bold <i>word</i></strong>.</p>
    <h3>Two</h3><blockquote><p>Quote</p></blockquote>
    <ol start="3"><li>First<li>Second</ol></article><aside>More</aside></main>`,
    { sourceUrl: "https://example.org/a" });
  assert.equal(doc.title, "Notes & Ideas");
  assert.equal(doc.author, "Lin");
  assert.equal(doc.sourceUrl, "https://example.org/a");
  assert.deepEqual(doc.paragraphs, ["## One", "Short.", "Short.", "The bold word.", "## Two", "Quote", "3. First", "4. Second"]);
  const meta = sanitizeDocumentMeta(doc.meta);
  assert.equal(meta.cards?.[5], true);
  assert.deepEqual(meta.inlineStyles?.[3], [{ start: 4, end: 9, bold: true }, { start: 9, end: 13, bold: true, italic: true }]);
  assert.deepEqual(extractDocToc(doc).map(h => h.paragraphIndex), [0, 4]);
});

test("file parsing never executes active content or links to external images", () => {
  const doc = parseHtmlArticle(`<script>alert(1)</script><style>body{}</style>
    <div hidden>hide</div><template>skip</template><iframe srcdoc="bad"></iframe>
    <div aria-hidden="true">hide</div><p style="display: none">hide</p>
    <p>Hello &copy; &amp; &#x1F600;<br>World</p>
    <img src="file:///tmp/bad.jpg"><img src="https://example.org/bad">
    <img src="data:image/png;base64,YWJj" alt="OK" onerror="bad()">
    <div>中文</div>`, { fileName: "本地记录.HTM" });
  assert.equal(doc.title, "本地记录");
  assert.equal(sanitizeDocumentMeta(doc.meta).htmlFileName, "本地记录.HTM");
  assert.deepEqual(doc.paragraphs, ["Hello © & 😀", "World", "[图片]\ndata:image/png;base64,YWJj\nOK", "中文"]);
  assert.throws(() => parseHtmlArticle("<script>alert(1)</script>"), /没有找到/);
});

test("web images use the final URL and tables, code and lists retain reader structure", () => {
  const doc = parseHtmlArticle(`<main><h1>Test</h1><pre><code>a &lt; b\n  c</code></pre>
    <img src="../fig.png" alt="Diagram"><img src="javascript:alert(1)">
    <table><tr><th>A<th>B<tr><td>1<td>2</table>
    <ul><li><b>Hello</b><ul><li>Nested</li></ul></li></ul></main>`,
    { sourceUrl: "https://example.org/path/test" });
  assert.equal(doc.paragraphs[0], "[代码块]\na < b\n  c");
  assert.deepEqual(parseImageParagraph(doc.paragraphs[1]), { url: "https://example.org/fig.png", alt: "Diagram" });
  assert.deepEqual(sanitizeDocumentMeta(doc.meta).tables?.[2], { headers: ["A", "B"], rows: [["1", "2"]] });
  assert.deepEqual(doc.paragraphs.slice(3), ["• Hello", "• Nested"]);
  assert.equal(doc.meta.inlineStyles?.[3][0].start, 2);
});

test("no 100-paragraph cutoff or first-article truncation on multi-article pages", () => {
  const doc = parseHtmlArticle('<main><article>' + '<p>A</p>'.repeat(120) + '</article><article><p>Last</p></article></main>');
  assert.equal(doc.paragraphs.length, 121);
  assert.equal(doc.paragraphs.at(-1), "Last");
});

test("honors legacy Chinese encodings with header or meta charset", () => {
  const bytes = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
  assert.equal(decodePage(bytes, "text/html; charset=GBK"), "中文");
  assert.equal(decodePage(Buffer.concat([Buffer.from('<meta charset="gb2312">'), bytes])).slice(-2), "中文");
});

test("skips hidden cells and does not use a separate recommendation as the article", () => {
  const doc = parseHtmlArticle(`<main><p>Intro</p><table><tr><th>A<th hidden>Hidden<tr><td>1<td hidden>2</table></main>
    <article>Other writing</article>`);
  assert.deepEqual(doc.paragraphs, ["Intro", "[表格]\nA\n1"]);
  assert.throws(() => parseHtmlArticle("<body hidden>Private text</body>"), /没有找到可读正文/);
});

test("sanitizeImageCaption strips raw URLs, image filenames and generic placeholders while keeping real captions", () => {
  const url = "https://storage.googleapis.com/gweb-cloudblog-publish/images/build-reliable-guardrails-.max-1400x1400.jpg";
  assert.equal(sanitizeImageCaption(url, url), "");
  assert.equal(sanitizeImageCaption("https://example.com/a.png"), "");
  assert.equal(sanitizeImageCaption("build-reliable-guardrails-.max-1400x1400.jpg", url), "");
  assert.equal(sanitizeImageCaption("IMG_20261227.PNG"), "");
  assert.equal(sanitizeImageCaption("image"), "");
  assert.equal(sanitizeImageCaption("文章插图"), "");
  assert.equal(sanitizeImageCaption("Figure 1: Multi-agent verification loop", url), "Figure 1: Multi-agent verification loop");
  assert.equal(sanitizeImageCaption("系统架构图", url), "系统架构图");
});

test("strips URL image alt, deduplicates adjacent duplicate images, and trims trailing Related articles & Posted in blocks", () => {
  const hero = "https://storage.googleapis.com/blog/hero.max-1400x1400.jpg";
  const bodyImg = "https://storage.googleapis.com/blog/chart.max-1200x1200.jpg";
  const doc = parseHtmlArticle(`
    <article class="nRhiJb-qJTHM">
      <h1>Designing Better Loops</h1>
      <img src="${hero}" alt="${hero}">
      <p>Verification gates keep multi-agent coding loops reliable across long tasks by validating every requirement against executable tests.</p>
      <img src="${bodyImg}" alt="${bodyImg}">
      <img src="${bodyImg}" alt="chart.max-1200x1200.jpg">
      <p>In our evaluation runs, we also discuss related articles and benchmarks inside the main body without truncating normal prose.</p>
      <p>Finally, persisting structured memory on disk keeps constraints intact across compaction boundaries in production workflows.</p>
      <section class="nRhiJb-DARUcf">
        <p>Posted in</p>
        <ul><li>Developers &amp; Practitioners</li></ul>
        <h5>Related articles</h5>
        <div>
          <img src="https://storage.googleapis.com/blog/card1.jpg" alt="https://storage.googleapis.com/blog/card1.jpg">
          <p>DevOps &amp; SRE</p>
          <h4>Put chaos on a schedule</h4>
          <p>By Deepanshu Kalra • 9-minute read</p>
        </div>
      </section>
    </article>
  `, { sourceUrl: "https://cloud.google.com/blog/post" });

  assert.equal(doc.paragraphs.length, 5);
  assert.deepEqual(parseImageParagraph(doc.paragraphs[0]), { url: hero, alt: "" });
  assert.deepEqual(parseImageParagraph(doc.paragraphs[2]), { url: bodyImg, alt: "" });
  assert.ok(doc.paragraphs[3].includes("related articles and benchmarks"));
  assert.ok(doc.paragraphs[4].includes("compaction boundaries"));
  assert.ok(!doc.paragraphs.some((p) => /Related articles|Posted in|Put chaos|Deepanshu/.test(p)));
});

test("skips semantic boilerplate containers and trims Chinese trailing recommendation sections", () => {
  const doc = parseHtmlArticle(`
    <main>
      <article>
        <h1>多智能体工程实践</h1>
        <p>在大型代码仓库中，引入确定性校验门禁可以显著降低模型在多轮修改中产生的隐性回归问题。</p>
        <p>结合自动化测试与结构化记忆文件，可以在上下文压缩后依然保持关键约束不丢失。</p>
        <p>经过多轮生产环境验证，这套方案在复杂重构任务上的首次通过率得到了稳定提升。</p>
        <div class="newsletter-box"><p>立即订阅我们的周报</p></div>
        <div class="related-posts"><p>不应该出现的语义容器内容</p></div>
        <h2>推荐阅读</h2>
        <p>另一篇推荐文章标题</p>
      </article>
    </main>
  `, { sourceUrl: "https://example.cn/post" });

  assert.equal(doc.paragraphs.length, 3);
  assert.ok(!doc.paragraphs.some((p) => /订阅|推荐阅读|另一篇|语义容器/.test(p)));
});
