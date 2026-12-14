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
};
