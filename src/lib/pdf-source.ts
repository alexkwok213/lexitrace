export async function pdfFingerprint(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

// Keep original files out of JSON snapshots and cloud deltas.
// Copy incoming File objects into a standalone Blob so moving/renaming the local PDF on disk never breaks IndexedDB reads.
export async function pdfSource(key: string | string[], file?: Blob | null): Promise<Blob | undefined> {
  let payload: Blob | null | undefined = file;
  if (file) {
    const buf = await file.arrayBuffer();
    payload = new Blob([buf], { type: file.type || "application/pdf" });
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lexitrace-pdf-sources", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("files", payload === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("files");
      const read = payload === undefined && typeof key === "string" ? store.get(key) : null;
      if (payload !== undefined) {
        for (const id of Array.isArray(key) ? key : [key]) {
          if (payload === null) store.delete(id);
          else store.put(payload, id);
        }
      }
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Only load the Supabase browser SDK for signed-in original readers.
async function pdfStorage() {
  const [{ createClient }, storage] = await Promise.all([import("./supabase/client"), import("./pdf-cloud")]);
  return { client: createClient(), ...storage };
}

export async function syncPdf(uid: string, hash: string, file: Blob) {
  const { client, uploadPdf } = await pdfStorage();
  await uploadPdf(client, uid, hash, file);
}

export async function fetchPdf(uid: string, hash: string) {
  const { client, downloadPdf } = await pdfStorage();
  return downloadPdf(client, uid, hash);
}
