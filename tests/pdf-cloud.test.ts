import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { downloadPdf, removePdf, uploadPdf } from "../src/lib/pdf-cloud";
import { sanitizeDocumentMeta } from "../src/lib/doc-meta";

const hash = "a".repeat(64);

test("legacy PDF references survive sync without turning a chapter into a whole-book duplicate", () => {
  const meta = sanitizeDocumentMeta({ pdfSourceHash: hash });
  assert.equal(meta.pdfSourceHash, hash);
  assert.equal(meta.pdfHash, undefined);
  assert.equal(sanitizeDocumentMeta({ pdfSourceHash: "../bad" }).pdfSourceHash, undefined);
});

test("resume interrupted PDF uploads, check bounds, read in order and isolate accounts", async () => {
  const files = new Map<string, Blob>();
  let online = false;
  const client = { storage: { from(bucket: string) {
    assert.equal(bucket, "lexitrace-pdfs");
    return {
      list: (prefix: string) => ({
        data: [...files.keys()].reverse().filter(key => key.startsWith(prefix + "/"))
          .map(key => ({ name: key.slice(prefix.length + 1) })),
      }),
      upload(path: string, body: Blob) {
        assert.ok(body.size <= 4 * 1024 * 1024);
        assert.equal(body.type, "application/octet-stream");
        assert.ok(!files.has(path));
        if (files.size && !online) return { error: new Error("offline") };
        files.set(path, body);
        return {};
      },
      download: (key: string) => ({ data: files.get(key) }),
      remove(keys: string[]) { keys.forEach(key => files.delete(key)); return {}; },
    };
  } } } as unknown as SupabaseClient;
  const file = new Blob(["%PDF", new Uint8Array(4 * 1024 * 1024), "end"]);
  await assert.rejects(uploadPdf(client, "a1", hash, file), /offline/);
  assert.equal(files.size, 1);
  await assert.rejects(downloadPdf(client, "a1", hash), /同步完整/);
  online = true;
  await uploadPdf(client, "a1", hash, file);
  await uploadPdf(client, "a1", hash, file);
  const restored = await downloadPdf(client, "a1", hash);
  assert.deepEqual(await restored?.arrayBuffer(), await file.arrayBuffer());
  assert.equal(await downloadPdf(client, "b2", hash), undefined);
  await assert.rejects(downloadPdf(client, "../a1", hash));
  await assert.rejects(removePdf(client, "a1", "../file"));
  await removePdf(client, "b2", hash);
  assert.equal(files.size, 2);
  await removePdf(client, "a1", hash);
  assert.equal(files.size, 0);
});
