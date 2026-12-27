// Keep original files out of JSON snapshots and cloud deltas.
// Copy incoming File objects into a standalone Blob so moving/renaming the local PDF on disk never breaks IndexedDB reads.
export async function pdfSource(key: string, file?: Blob | null): Promise<Blob | undefined> {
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
      const read = payload === undefined ? store.get(key) : null;
      if (payload === null) store.delete(key);
      else if (payload) store.put(payload, key);
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
