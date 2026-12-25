import os from "os";
import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { parseMarkdownDocument } from "@/lib/markdown";
import { readLocalSettings, readState, writeState } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { readCloudKnowledge, writeCloudKnowledge } from "@/lib/supabase/knowledge";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import type { DocumentItem, KnowledgeState } from "@/lib/types";

const DEFAULT_LOCAL_FOLDER =
  process.env.LEXITRACE_MD_DIR || path.join(os.homedir(), "Documents");

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      folderPath?: string;
      filename?: string;
      markdownContent?: string;
    };

    const auth = isSupabaseConfigured()
      ? await getAuthenticatedUser()
      : { supabase: null, user: null };

    const isCloud = Boolean(auth.supabase && auth.user);
    const state: KnowledgeState =
      isCloud && auth.supabase && auth.user
        ? {
            ...(await readCloudKnowledge(auth.supabase, auth.user.id)),
            settings: readLocalSettings(),
          }
        : readState();

    const saveCurrentState = async (next: KnowledgeState) => {
      if (isCloud && auth.supabase && auth.user) {
        await writeCloudKnowledge(auth.supabase, auth.user.id, next);
        // Mirror updated cloud state back to local JSON backup
        writeState(next);
      } else {
        writeState(next);
      }
    };

    const now = new Date().toISOString();

    // Case 1: Single uploaded .md file content from browser
    if (body.markdownContent) {
      const filename = body.filename || "untitled.md";
      const parsed = parseMarkdownDocument(body.markdownContent, filename);
      if (parsed.paragraphs.length === 0) {
        return NextResponse.json({ error: "Markdown 文件正文为空" }, { status: 400 });
      }
      const newDoc: DocumentItem = {
        id: `doc-md-${Date.now()}`,
        title: parsed.title,
        subtitle: `导入自 ${filename}`,
        author: parsed.author || "本地 Markdown",
        sourceUrl: parsed.sourceUrl,
        kind: parsed.kind,
        status: "unread",
        bookmarked: false,
        tags: parsed.tags,
        summary: parsed.summary,
        paragraphs: parsed.paragraphs,
        createdAt: now,
        updatedAt: now,
      };
      state.documents = [newDoc, ...state.documents];
      await saveCurrentState(state);
      return NextResponse.json({ imported: [newDoc], skipped: [], state });
    }

    // Case 2: Scan local folder for .md files
    const targetDir = (body.folderPath || DEFAULT_LOCAL_FOLDER).trim();
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      return NextResponse.json(
        { error: `找不到本地文件夹：${targetDir}` },
        { status: 404 }
      );
    }

    const files = fs
      .readdirSync(targetDir)
      .filter((f) => f.toLowerCase().endsWith(".md") && !f.startsWith("."))
      .sort();

    const imported: DocumentItem[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      const fullPath = path.join(targetDir, file);
      const raw = fs.readFileSync(fullPath, "utf-8");
      const parsed = parseMarkdownDocument(raw, file);
      if (parsed.paragraphs.length === 0) continue;

      const existingIdx = state.documents.findIndex(
        (d) =>
          d.subtitle === `本地文件：${file}` ||
          d.title.toLowerCase() === parsed.title.toLowerCase()
      );

      if (existingIdx >= 0) {
        // Update paragraphs & metadata in place while preserving doc id & user highlights
        const existing = state.documents[existingIdx];
        state.documents[existingIdx] = {
          ...existing,
          title: parsed.title,
          subtitle: `本地文件：${file}`,
          author: parsed.author || existing.author,
          sourceUrl: parsed.sourceUrl || existing.sourceUrl,
          summary: parsed.summary || existing.summary,
          tags: Array.from(new Set([...existing.tags, ...parsed.tags])),
          paragraphs: parsed.paragraphs,
          updatedAt: now,
        };
        skipped.push(file);
        continue;
      }

      const newDoc: DocumentItem = {
        id: `doc-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: parsed.title,
        subtitle: `本地文件：${file}`,
        author: parsed.author || "本地 Markdown",
        sourceUrl: parsed.sourceUrl,
        kind: parsed.kind,
        status: "unread",
        bookmarked: false,
        tags: parsed.tags,
        summary: parsed.summary,
        paragraphs: parsed.paragraphs,
        createdAt: now,
        updatedAt: now,
      };

      imported.push(newDoc);
      state.documents.unshift(newDoc);
    }

    await saveCurrentState(state);

    return NextResponse.json({
      folderPath: targetDir,
      totalFound: files.length,
      importedCount: imported.length,
      updatedCount: skipped.length,
      importedTitles: imported.map((d) => d.title),
      state,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "导入失败" },
      { status: 500 }
    );
  }
}
