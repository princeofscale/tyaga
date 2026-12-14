import { Capacitor, registerPlugin } from "@capacitor/core";
import { Directory, Encoding, Filesystem, type FilesystemPlugin } from "@capacitor/filesystem";
import { Share, type SharePlugin } from "@capacitor/share";

export type BackupFilePlugin = {
  begin(options: { name: string; length: number }): Promise<{ status: "ready"; id: string } | { status: "cancelled" }>;
  append(options: { id: string; offset: number; text: string }): Promise<void>;
  save(options: { id: string }): Promise<{ status: "verified" }>;
  abort(options: { id: string }): Promise<void>;
};

const nativeBackup = registerPlugin<BackupFilePlugin>("BackupFile");
type ShareIO = { files: Pick<FilesystemPlugin, "writeFile" | "appendFile" | "deleteFile">; share: Pick<SharePlugin, "share"> };

// Keep each bridge call bounded and never cut a surrogate pair between UTF-8 encoders.
function* chunks(text: string) {
  for (let offset = 0; offset < text.length;) {
    let end = Math.min(offset + 65536, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    yield { offset, text: text.slice(offset, end) };
    offset = end;
  }
}

async function writeDocument(plugin: BackupFilePlugin, name: string, text: string) {
  const session = await plugin.begin({ name, length: text.length });
  if (session.status === "cancelled") return "cancelled" as const;
  if (session.status !== "ready" || !session.id) throw new Error("Не удалось открыть файл.");
  const { id } = session;
  try {
    for (const chunk of chunks(text)) await plugin.append({ id, ...chunk });
    const result = await plugin.save({ id });
    if (result?.status !== "verified") throw new Error("Не удалось проверить сохранённую копию.");
    return result.status;
  } catch (error) {
    await plugin.abort({ id }).catch(() => undefined);
    throw error;
  }
}

function cancelled(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return (error instanceof Error && error.name === "AbortError") || /^(?:share )?cancel(?:l)?ed[.!]?$/i.test(message.trim());
}

async function shareFile(name: string, text: string, { files, share }: ShareIO) {
  // A previous recipient must not gain access to a newer backup via its old FileProvider URI.
  const target = { path: `tyaga-share-${crypto.randomUUID()}/${name}`, directory: Directory.Cache };
  let uri: string | undefined;
  let handedOff = false;
  try {
    for (const { offset, text: data } of chunks(text)) {
      const options = { ...target, data, encoding: Encoding.UTF8 };
      if (offset === 0) ({ uri } = await files.writeFile({ ...options, recursive: true }));
      else await files.appendFile(options);
    }
    if (!uri) throw new Error("Не удалось подготовить файл для отправки.");
    try {
      const result = await share.share({ title: name, files: [uri] });
      // On Android this can resolve with an empty activityType after closing the picker.
      // Never treat that as a confirmed recipient or the cache as an external copy.
      handedOff = true;
      return result?.activityType?.trim() ? "shared" as const : "cancelled" as const;
    } catch (error) {
      if (cancelled(error)) return "cancelled" as const;
      throw new Error("Не удалось передать файл. Попробуй ещё раз.", { cause: error });
    }
  } finally {
    // A selected receiver may open the URI asynchronously, even after the sheet returns.
    if (!handedOff) await files.deleteFile(target).catch(() => undefined);
  }
}

export async function exportDeviceFile(
  name: string, text: string, mode: "save" | "share",
  plugin: BackupFilePlugin | null = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("BackupFile") ? nativeBackup : null,
  io: ShareIO = { files: Filesystem, share: Share },
): Promise<"verified" | "shared" | "cancelled"> {
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _().-]{0,119}\.(?:json|csv)$/u.test(name) || !text.length) {
    throw new Error("Проверь имя и содержимое файла.");
  }
  // Only an absent plugin permits fallback. A failed or cancelled save must never open Share.
  if (mode === "save" && plugin) return writeDocument(plugin, name, text);
  return shareFile(name, text, io);
}
