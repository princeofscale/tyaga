export type BackupFileResult = "verified" | "download" | "shared" | "cancelled";

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return "download" as const; // The browser does not tell us whether the download completed.
}

/** Only 'verified' means that Android re-opened the external document and matched SHA-256. */
export async function saveBackupFile(
  name: string, text: string, mode: "save" | "share" = "save",
): Promise<BackupFileResult> {
  if (import.meta.env?.MODE !== "device") return download(name, text, "application/json");
  const { exportDeviceFile } = await import("../device/backupFile");
  return exportDeviceFile(name, text, mode);
}

/** Existing CSV and auxiliary exports retain Share on device, without swallowing failures. */
export async function saveFile(name: string, text: string, type = "application/json"): Promise<BackupFileResult> {
  if (import.meta.env?.MODE !== "device") return download(name, text, type);
  return saveBackupFile(name, text, "share");
}
