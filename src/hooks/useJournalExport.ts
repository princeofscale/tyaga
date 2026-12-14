import type { AccountProfile } from "../lib/account";
import { localDate } from "../lib/calendar";
import type { Draft } from "../lib/draft";
import { entryName, type ProductData, type Settings, type Workout } from "../lib/model";
import { useEffect, useEffectEvent, useRef } from "react";
import { checkedJournalStorage } from "../lib/checkedJournalStorage";
import { saveBackupFile, saveFile } from "../lib/saveFile";
import { archiveParts, draftArchive, sealArchive, type ArchivePart } from "../domain/JournalArchive";
import { getCurrentTheme } from "../lib/theme";
import { CsvExport } from "../domain/CsvExport";
import { JournalBackup, type WeightBackup } from "../domain/JournalBackup";
import { UserPreferences } from "../domain/UserPreferences";

type UseJournalExportOptions = {
  account: AccountProfile;
  workouts: Workout[];
  settings: Settings;
  product: ProductData;
  draft: Draft | null;
  autoBackupReady: boolean;
  getWeightsBackup: () => WeightBackup;
  getMassAt: (dateIso: string, fallback: number | null) => number | null;
  onToast: (message: string) => void;
};

/**
 * Provides full JSON backup export, spreadsheet CSV export, and emergency active-draft export.
 */
export function useJournalExport({
  account,
  workouts,
  settings,
  product,
  draft,
  getWeightsBackup,
  getMassAt,
  onToast,
  autoBackupReady,
}: UseJournalExportOptions) {
  const exporting = useRef(false);
  const lastWarning = useRef(false);
  const create = async () => {
    const todayIso = localDate(new Date(), account.timeZone);
    const { NutritionStore } = await import("../domain/AdaptiveNutritionEngine");
    const { nutrition, preferences } = checkedJournalStorage(storage => ({
      nutrition: new NutritionStore(account.id, storage).readRaw(todayIso) ?? undefined,
      preferences: UserPreferences.readLocal(account.id, storage),
    }));
    return archiveParts(JournalBackup.create(
      workouts, settings, product, getWeightsBackup(), getCurrentTheme(),
      { displayName: account.displayName, timeZone: account.timeZone, bodyMassKg: getMassAt(todayIso, account.bodyMassKg) },
      nutrition, preferences,
    ), draft);
  };

  const checkpoint = async (beforeRestore = true) => {
    if (import.meta.env.MODE !== "device") return;
    if (!autoBackupReady) {
      if (beforeRestore) throw new Error("Сначала дождись загрузки своего журнала. Перенос не начат.");
      return;
    }
    const at = Date.now();
    const day = localDate(new Date(at), account.timeZone);
    const { recoveryList, saveRecovery } = await import("../device/recoveryStore");
    const latest = (await recoveryList(account.id)).find(p => !p.beforeRestore);
    if (!beforeRestore && latest?.day === day && latest.count === workouts.length && latest.draft === !!draft &&
        at >= latest.at && at - latest.at < 15 * 60_000) return;
    const parts = await create();
    const files: string[] = [];
    for (const part of parts) files.push(await sealArchive(part));
    await saveRecovery(account.id, { at, day, count: workouts.length, draft: !!draft, beforeRestore }, files);
  };
  const saveDaily = useEffectEvent(() => {
    void checkpoint(false).then(() => { lastWarning.current = false; }, () => {
      if (!lastWarning.current) onToast("Не удалось обновить автокопию. Проверь место на телефоне и сохрани журнал в файл.");
      lastWarning.current = true;
    });
  });
  useEffect(() => {
    if (import.meta.env.MODE !== "device" || !autoBackupReady) return;
    // Never serialize the whole journal on a set tap or during initial rendering.
    const timer = setTimeout(saveDaily, 3500);
    return () => clearTimeout(timer);
  }, [autoBackupReady, account.id, workouts, settings, product, draft]);

  const write = async (source: () => Promise<ArchivePart[]>, name: string, mode: "save" | "share") => {
    if (exporting.current) return;
    exporting.current = true;
    try {
      const parts = await source();
      let outcome: Awaited<ReturnType<typeof saveBackupFile>> | undefined;
      for (const [i, part] of parts.entries()) {
        const suffix = parts.length === 1 ? "" : `-${i + 1}-of-${parts.length}`;
        if (suffix) onToast(`Сохрани все части копии. Сейчас часть ${i + 1} из ${parts.length}.`);
        outcome = await saveBackupFile(`${name}${suffix}.json`, await sealArchive(part), mode);
        if (outcome === "cancelled") {
          onToast(parts.length === 1 ? "Сохранение отменено." : `Отменено на части ${i + 1} из ${parts.length}. Копия неполная.`);
          return;
        }
      }
      const count = parts.length > 1 ? ` Проверь, что у тебя все части: ${parts.length}.` : "";
      onToast(outcome === "verified" ? "Копия сохранена и проверена." : outcome === "download"
        ? "Загрузка началась. Проверь файл в загрузках." + count : "Файл передан другому приложению. Проверь, что оно сохранило копию." + count);
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Не удалось сохранить копию. Проверь свободное место.");
    } finally { exporting.current = false; }
  };
  const exportHistory = (mode: "save" | "share" = "save") => write(create, `tyaga-${localDate()}`, mode);

  const exportCsv = () => {
    if (!workouts.length) {
      onToast("В журнале пока нет тренировок для экспорта в CSV.");
      return Promise.resolve();
    }
    const csv = CsvExport.workoutsToCsv(workouts, entryName);
    return saveFile(`tyaga-workouts-${localDate()}.csv`, csv, "text/csv;charset=utf-8").then(
      (result) => onToast(result === "cancelled" ? "Экспорт отменён." : result === "shared" ? "CSV передан другому приложению." : "Загрузка CSV началась."),
      (e) => onToast(e instanceof Error ? e.message : "Не удалось сохранить CSV"),
    );
  };

  const exportDraft = () => {
    if (draft) void write(async () => [draftArchive(draft)], "tyaga-draft", "save");
  };

  return { exportHistory, exportCsv, exportDraft, checkpoint };
}
