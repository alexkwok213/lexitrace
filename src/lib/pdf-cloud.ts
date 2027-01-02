import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "lexitrace-pdfs";
const PART_BYTES = 4 * 1024 * 1024;

function folder(uid: string, hash: string) {
  if (!/^[a-f0-9-]+$/.test(uid) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("PDF 标识无效");
  return uid + "/" + hash;
}

async function listParts(client: SupabaseClient, prefix: string) {
  const { data, error } = await client.storage.from(BUCKET).list(prefix, { limit: 1000 });
  if (error) throw error;
  return new Set(data.map(item => item.name));
}

// The caller persists the document first. Storage policies reject writes after deletion.
// Deterministic part names allow interrupted uploads to resume without overwriting data.
export async function uploadPdf(client: SupabaseClient, uid: string, hash: string, file: Blob) {
  const prefix = folder(uid, hash);
  const count = Math.ceil(file.size / PART_BYTES);
  if (!count || count > 1000) throw new Error("原件大小超出同步范围");
  const parts = await listParts(client, prefix);
  for (let i = 0; i < count; i++) {
    const name = i + "-" + count;
    if (parts.has(name)) continue;
    const body = file.slice(i * PART_BYTES, (i + 1) * PART_BYTES, "application/octet-stream");
    const { error } = await client.storage.from(BUCKET).upload(prefix + "/" + name, body, {
      contentType: body.type, upsert: false,
    });
    // A second tab may have finished the same part while this one was sending.
    if (error && !(await listParts(client, prefix)).has(name)) throw error;
  }
}

export async function downloadPdf(client: SupabaseClient, uid: string, hash: string) {
  const prefix = folder(uid, hash);
  const names = await listParts(client, prefix);
  if (names.size === 0) return undefined;
  const blobs: Blob[] = [];
  for (let i = 0; i < names.size; i++) {
    const name = i + "-" + names.size;
    if (!names.has(name)) throw new Error("原件还没有同步完整");
    const { data, error } = await client.storage.from(BUCKET).download(prefix + "/" + name);
    if (error) throw error;
    blobs.push(data);
  }
  return new Blob(blobs, { type: "application/pdf" });
}

// Called after document deletion using the user's session. Storage checks remaining references.
export async function removePdf(client: SupabaseClient, uid: string, hash: string) {
  const prefix = folder(uid, hash);
  const names = await listParts(client, prefix);
  if (names.size) {
    const { error } = await client.storage.from(BUCKET).remove(Array.from(names, name => prefix + "/" + name));
    if (error) throw error;
  }
}
