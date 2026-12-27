import test from "node:test";
import assert from "node:assert/strict";
import { parseHtmlArticle, decodePage } from "../src/lib/html-import";
import { sanitizeDocumentMeta, extractDocToc } from "../src/lib/doc-meta";
import { parseImageParagraph } from "../src/lib/media-blocks";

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
