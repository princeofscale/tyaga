import type { AccountProfile } from "../lib/account";
import { localDate } from "../lib/calendar";
import type { Draft } from "../lib/draft";
import { entryName, type ProductData, type Settings, type Workout } from "../lib/model";
import { saveFile } from "../lib/saveFile";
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
}: UseJournalExportOptions) {
  const exportHistory = async () => {
    const todayIso = localDate(new Date(), account.timeZone);
    const { NutritionStore } = await import("../domain/AdaptiveNutritionEngine");
    const nutrition = new NutritionStore(account.id).readRaw(todayIso) ?? undefined;
    const preferences = UserPreferences.readLocal(account.id);
    return saveFile(
      `tyaga-${localDate()}.json`,
      JSON.stringify(
        JournalBackup.create(
          workouts,
          settings,
          product,
          getWeightsBackup(),
          getCurrentTheme(),
          {
            displayName: account.displayName,
            timeZone: account.timeZone,
            bodyMassKg: getMassAt(todayIso, account.bodyMassKg),
          },
          nutrition,
          preferences,
        ),
        null,
        2,
      ),
    ).then(
      () => onToast("Твои данные выгружены. Примеры в файл не входят."),
      (e) => onToast(e instanceof Error ? e.message : "Не удалось сохранить файл"),
    );
  };

  const exportCsv = () => {
    if (!workouts.length) {
      onToast("В журнале пока нет тренировок для экспорта в CSV.");
      return Promise.resolve();
    }
    const csv = CsvExport.workoutsToCsv(workouts, entryName);
    return saveFile(`tyaga-workouts-${localDate()}.csv`, csv, "text/csv;charset=utf-8").then(
      () => onToast("Журнал выгружен в CSV для таблиц."),
      (e) => onToast(e instanceof Error ? e.message : "Не удалось сохранить CSV"),
    );
  };

  const exportDraft = () => {
    if (draft) void saveFile("tyaga-draft.json", JSON.stringify(draft, null, 2));
  };

  return { exportHistory, exportCsv, exportDraft };
}
