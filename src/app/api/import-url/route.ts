import { NextResponse } from "next/server";

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export async function POST(request: Request) {
  try {
    const { url } = (await request.json()) as { url?: string };
    if (!url || !/^https?:\/\//i.test(url.trim())) {
      return NextResponse.json({ error: "请输入有效的 http(s) 网址" }, { status: 400 });
    }

    const res = await fetch(url.trim(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `网页抓取失败 (HTTP ${res.status})，可以直接复制正文粘贴导入` },
        { status: 502 }
      );
    }

    const html = await res.text();

    const titleMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : new URL(url.trim()).hostname;

    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<header[\s\S]*?<\/header>/gi, " ");

    const articleMatch = cleaned.match(/<article[\s\S]*?<\/article>/i) || cleaned.match(/<main[\s\S]*?<\/main>/i);
    const scope = articleMatch ? articleMatch[0] : cleaned;

    const pMatches = [...scope.matchAll(/<(p|h2|h3|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)];
    const paragraphs = pMatches
      .map((m) => stripTags(m[2]))
      .filter((p) => p.length >= 35)
      .slice(0, 60);

    if (paragraphs.length === 0) {
      return NextResponse.json(
        { error: "未能自动提取到正文段落（可能是动态渲染网页），请直接复制全文粘贴导入。" },
        { status: 422 }
      );
    }

    return NextResponse.json({
      title,
      author: new URL(url.trim()).hostname.replace(/^www\./, ""),
      sourceUrl: url.trim(),
      paragraphs,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `抓取超时或失败：${error.message}，建议使用「粘贴正文」导入`
            : "抓取失败",
      },
      { status: 500 }
    );
  }
}
