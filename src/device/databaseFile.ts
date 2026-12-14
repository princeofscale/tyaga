// Returning from put() only means that a write has been queued. Wait for the
// transaction, including quota checks, before handing success back to the UI.
function transact<T>(mode: "readonly" | "readwrite", operation: (files: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("tyaga-device", 1);
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      reject(new Error("Хранилище занято другим окном"));
    };
    open.onupgradeneeded = () => {
      if (blocked) open.transaction?.abort();
      else open.result.createObjectStore("files");
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const connection = open.result;
      if (blocked) return connection.close();
      try {
        const tx = connection.transaction("files", mode, { durability: "strict" });
        tx.onabort = () => reject(tx.error ?? new Error("Запись на устройство прервана"));
        const request = operation(tx.objectStore("files"));
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        // open/transaction/put can also fail synchronously in a WebView.
        reject(error);
      } finally {
        // close lets pending transactions finish, but prevents new ones.
        connection.close();
      }
    };
  });
}

export const deviceFile = {
  read: () => transact<Uint8Array | undefined>("readonly", (files) => files.get("db")),
  write: (bytes: Uint8Array) => transact("readwrite", (files) => files.put(bytes, "db")),
  create: (bytes: Uint8Array) => transact("readwrite", (files) => files.add(bytes, "db")),
  /** Keep the original in this private store, never in a shareable backup. A
   * competing tab may already have restored it: compare inside the write tx. */
  isolate: (expected: Uint8Array | undefined, values: [string, string][], replacement?: Uint8Array) =>
    transact("readwrite", (files) => {
      const request = files.get("db");
      request.onsuccess = () => {
        const current: unknown = request.result;
        if (current !== expected && !(current instanceof Uint8Array && expected instanceof Uint8Array &&
          current.length === expected.length && current.every((value, i) => value === expected[i]))) {
          files.transaction.abort();
          return;
        }
        files.add({ values, ...(replacement ? { original: current } : {}) }, `isolated:${crypto.randomUUID()}`);
        if (replacement) files.put(replacement, "db");
      };
      return request;
    }),
};
