// Keep original files out of JSON snapshots and cloud deltas.
export async function pdfSource(key: string, file?: Blob | null): Promise<Blob | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lexitrace-pdf-sources", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("files", file === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("files");
      const read = file === undefined ? store.get(key) : null;
      if (file === null) store.delete(key);
      else if (file) store.put(file, key);
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
