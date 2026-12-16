import type { ImportedData } from "./import-zip";
export interface LocalPack extends ImportedData {
  id: string;
  sourceId: string;
  importedAt: string;
}
export interface LocalSummary {
  id: string;
  sourceId: string;
  importedAt: string;
  manifest: ImportedData["manifest"];
  bytes: number;
}
export const isLocalPack = (id: string) => /^local-[0-9a-f-]{36}$/.test(id);
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      let blocked = false;
      const request = indexedDB.open("lecturesight-local-packs", 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("packs", { keyPath: "id" });
        store.createIndex("sourceId", "sourceId", { unique: true });
        request.result.createObjectStore("summaries", { keyPath: "id" });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("blocked"));
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
    } catch (e) {
      reject(e);
    }
  });
}
async function transaction<T>(
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction, set: (value: T) => void) => void,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    let result: T;
    const tx = db.transaction(["packs", "summaries"], mode);
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error("aborted"));
    };
    tx.onerror = () => {};
    try {
      action(tx, (v) => {
        result = v;
      });
    } catch (e) {
      tx.abort();
      db.close();
      reject(e);
    }
  });
}
export const listLocalPacks = () =>
  transaction<LocalSummary[]>("readonly", (tx, set) => {
    const r = tx.objectStore("summaries").getAll();
    r.onsuccess = () => set(r.result);
  });
export const readLocalPack = (id: string) =>
  transaction<LocalPack | undefined>("readonly", (tx, set) => {
    const r = tx.objectStore("packs").get(id);
    r.onsuccess = () => set(r.result);
  });
export async function saveLocalPack(data: ImportedData): Promise<string> {
  const id = "local-" + crypto.randomUUID();
  const pack: LocalPack = {
    ...data,
    id,
    sourceId: data.manifest.lecture.id,
    importedAt: new Date().toISOString(),
  };
  return transaction<string>("readwrite", (tx, set) => {
    tx.objectStore("packs").add(pack);
    const { assets, originalManifest, ...summary } = pack;
    tx.objectStore("summaries").add(summary);
    set(id);
  });
}
export async function deleteLocalPack(id: string) {
  await transaction<void>("readwrite", (tx, set) => {
    tx.objectStore("packs").delete(id);
    tx.objectStore("summaries").delete(id);
    set(undefined);
  });
  try {
    localStorage.removeItem(`lecturesight-edits:${id}`);
  } catch {
    /* Storage may be blocked independently of IndexedDB. */
  }
}
/** Per-mount resolver: create URLs lazily, never the video in audio-only mode. */
export function localAssetResolver(assets: Record<string, Blob>) {
  const urls = new Map<string, string>();
  return {
    resolve: (file: string) => {
      if (!Object.hasOwn(assets, file)) return "";
      if (!urls.has(file)) urls.set(file, URL.createObjectURL(assets[file]!));
      return urls.get(file)!;
    },
    dispose: () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    },
  };
}
