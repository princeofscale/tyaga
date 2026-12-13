import type { EnergyStatus } from "../../domain/LaidDupV3";
import {
  LaidDupPlan,
  type LaidCalibrationGraduation,
  type LaidDay,
  type LaidLift,
  type LaidSubstitutions,
} from "../../domain/LaidDupPlan";
import { DAY_NAMES } from "../../domain/TrainingProgram";
import type { LaidMaxes, Routine, Workout } from "../../lib/types";

type UseLaidCycleActionsOptions = {
  workouts: Workout[];
  today: string;
  minorMode?: boolean;
  accountId?: string;
  energyStatus?: EnergyStatus;
  manualDeload?: boolean;
  onSave: (routine: Routine) => Promise<Routine>;
  replaceRoutinesBatch: (toDelete: Routine[], toCreate: Routine[]) => Promise<void>;
  setBusy: (busy: boolean) => void;
  setError: (error: string) => void;
  setNotice: (notice: string) => void;
};

/**
 * Encapsulates multi-routine mutation workflows for David Laid DUP v1/v2/v3 mesocycles
 * (weekdays, substitutions, TM autoregulation, calibration graduation, upgrades, deload toggle).
 */
export function useLaidCycleActions({
  workouts,
  today,
  minorMode,
  accountId,
  energyStatus,
  manualDeload,
  onSave,
  replaceRoutinesBatch,
  setBusy,
  setError,
  setNotice,
}: UseLaidCycleActionsOptions) {
  async function saveLaidWeekdays(cycle: Routine[], weekdays: Record<LaidDay, number>) {
    const updates = LaidDupPlan.withWeekdays(cycle, weekdays, workouts, today);
    if (!updates.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    let saved = 0;
    try {
      for (const routine of updates) {
        await onSave(routine);
        saved++;
      }
      const assigned = new Set(Object.values(weekdays));
      const restIdx = [0, 1, 2, 3, 4, 5, 6].find((d) => !assigned.has(d));
      setNotice(
        restIdx !== undefined
          ? `Дни цикла Лейда обновлены: выходной — ${DAY_NAMES[restIdx]}.`
          : "Дни цикла Лейда обновлены.",
      );
    } catch (e) {
      const msg =
        (e instanceof Error ? e.message : "Не удалось сохранить дни недели") +
        (saved ? ` Уже обновлено программ: ${saved} из ${updates.length} — проверь расписание и повтори.` : "");
      setError(msg);
      throw new Error(msg, { cause: e });
    } finally {
      setBusy(false);
    }
  }

  async function saveLaidSubstitutions(
    cycle: Routine[],
    substitutions: LaidSubstitutions | undefined,
    maxes: LaidMaxes,
    options?: { calibrationLifts?: LaidLift[]; painFlags?: LaidLift[] },
  ) {
    const { position } = LaidDupPlan.cycleState(cycle, workouts, today);
    const fromWeek = position.beforeStart ? 0 : position.week;
    const first = LaidDupPlan.cyclePeriodization(cycle);
    const active = first ? LaidDupPlan.maxesFor(first, fromWeek) : null;
    const filteredMaxes = first?.version === "v2" && active && maxes ? {
      squat: maxes.squat === active.squat ? first.maxes.squat : maxes.squat,
      bench: maxes.bench === active.bench ? first.maxes.bench : maxes.bench,
      deadlift: maxes.deadlift === active.deadlift ? first.maxes.deadlift : maxes.deadlift,
      ohp: maxes.ohp === active.ohp ? first.maxes.ohp : maxes.ohp,
    } : maxes;
    const updated = LaidDupPlan.withSubstitutions(cycle, substitutions, {
      maxes: filteredMaxes,
      fromWeek,
      calibrationLifts: options?.calibrationLifts,
      painFlags: options?.painFlags,
    });
    if (!updated.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    let saved = 0;
    try {
      for (const routine of updated) {
        await onSave(routine);
        saved++;
      }
      const count = substitutions ? Object.keys(substitutions).length : 0;
      setNotice(
        count > 0
          ? `Замены сохранены на весь цикл Лейда (${count}): веса, периодизация и объём обновлены.`
          : "Возвращены оригинальные упражнения цикла Лейда.",
      );
    } catch (e) {
      const msg =
        (e instanceof Error ? e.message : "Не удалось сохранить замены") +
        (saved ? ` Уже обновлено программ: ${saved} из ${updated.length} — проверь список и повтори.` : "");
      setError(msg);
      throw new Error(msg, { cause: e });
    } finally {
      setBusy(false);
    }
  }

  async function applyTmAutoreg(
    cycle: Routine[],
    updates: Array<{ lift: "squat" | "bench" | "deadlift" | "ohp"; toMax: number }>,
  ) {
    if (!updates.length) return;
    const first = LaidDupPlan.cyclePeriodization(cycle) ?? cycle[0].periodization!;
    if (first.version === "v2") {
      if (manualDeload || LaidDupPlan.cycleReturnState(cycle, workouts, today).plan.active) return;
      const result = LaidDupPlan.autoMaxes(first, workouts, today, { accountId, minorMode, energyStatus });
      if (!result) return;
      setBusy(true);
      setError("");
      try {
        for (const r of cycle) await onSave({ ...r, periodization: LaidDupPlan.applyAutoMaxes(r.periodization!, result) });
        setNotice(LaidDupPlan.autoNotice(result, first.substitutions, first.version));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось обновить ТМ");
      } finally {
        setBusy(false);
      }
      return;
    }
    const maxes = { ...first.maxes };
    for (const u of updates) maxes[u.lift] = u.toMax;
    const state = LaidDupPlan.cycleState(cycle, workouts, today);
    const from = state.position.beforeStart ? 0 : Math.min(state.totalWeeks - 1, state.position.week + 1);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const r of cycle) {
        await onSave({ ...r, periodization: LaidDupPlan.withMaxes(r.periodization!, maxes, from) });
      }
      setNotice(`TM обновлён по топ-сетам DUP ${first.version ?? "v2"} (с недели ${from + 1}).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось обновить TM");
    } finally {
      setBusy(false);
    }
  }

  async function recalc(cycle: Routine[]) {
    const first = cycle[0].periodization!;
    const suggestion = LaidDupPlan.suggestion(first, workouts, today);
    if (!suggestion.length) return;
    const maxes = { ...first.maxes };
    for (const s of suggestion) maxes[s.lift] = s.to;
    const state = LaidDupPlan.cycleState(cycle, workouts, today);
    const from = state.position.beforeStart ? 0 : state.position.week;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const r of cycle) {
        await onSave({ ...r, periodization: LaidDupPlan.withMaxes(r.periodization!, maxes, from) });
      }
      setNotice(`Максимумы обновлены: новые веса — с недели ${from + 1}, прошлые недели не меняются.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось пересчитать план");
    } finally {
      setBusy(false);
    }
  }

  async function graduateLaidCalibration(
    cycle: Routine[],
    graduations: LaidCalibrationGraduation[],
    fromWeek: number,
  ) {
    const updated = LaidDupPlan.graduateCalibration(cycle, graduations, fromWeek);
    if (!updated.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const r of updated) await onSave(r);
      const summary = graduations
        .map((g) => `${g.exerciseName}: ТМ ${LaidDupPlan.kg(g.suggestedTm)} кг`)
        .join(", ");
      const shownWeek = LaidDupPlan.rawWeekStart(updated[0].periodization!, fromWeek) + 1;
      setNotice(`Проценты DUP включены (${summary}). Новые веса действуют с недели ${shownWeek}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось завершить калибровку");
    } finally {
      setBusy(false);
    }
  }

  async function upgradeLaidCycleToV2(cycle: Routine[]) {
    setBusy(true);
    setError("");
    try {
      const upgraded = LaidDupPlan.upgradeCycleToV2(cycle, { minorMode });
      for (const r of upgraded) await onSave(r);
      setNotice(
        "Цикл обновлён до «Умного DUP v2»: календарные волны (3+1+3), автоадаптация ТМ, −68 % на поясницу, икры/пресс/задняя дельта и разгрузка на 7-й неделе.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось улучшить цикл");
    } finally {
      setBusy(false);
    }
  }

  async function upgradeLaidCycleToV3(cycle: Routine[]) {
    setBusy(true);
    setError("");
    try {
      const first = cycle[0]?.periodization;
      const oldWeek = first ? LaidDupPlan.weekOf(first.startMonday, today) : 0;
      const freshStart =
        !first || oldWeek >= LaidDupPlan.V3_WEEKS ? LaidDupPlan.startMonday(today, "this") : undefined;
      const upgraded = LaidDupPlan.upgradeCycleToV3(cycle, freshStart);
      await replaceRoutinesBatch(cycle, upgraded);
      setNotice(
        "Цикл обновлён до «DUP v3 · Hypertrophy Max»: 5 дней (PPL + Upper/Lower), 5+1 нед., 14 сетов груди, 8 сред. дельты и авторегуляция топ-сета.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось обновить цикл до DUP v3");
    } finally {
      setBusy(false);
    }
  }

  async function toggleLaidDeloadWeek(cycle: Routine[], rawWeek: number, enable: boolean) {
    const previous = LaidDupPlan.cyclePeriodization(cycle);
    if (!previous) return;
    setError("");
    setNotice("");
    if (!Number.isInteger(rawWeek) || rawWeek < 0 || rawWeek > 12 ||
        (previous.version === "v3" && rawWeek >= LaidDupPlan.V3_WEEKS)) {
      setError("Этой недели нет в цикле.");
      return;
    }
    if (cycle.every((routine) => LaidDupPlan.isDeloadWeek(LaidDupPlan.periodizationOf(routine), rawWeek) === enable)) return;
    if (enable && cycle.some((routine) => {
      const plan = LaidDupPlan.periodizationOf(routine);
      return (plan?.deloadWeeks?.length ?? 0) >= 3 && !LaidDupPlan.isDeloadWeek(plan, rawWeek);
    })) {
      setError("В цикле уже три разгрузочные недели. Сначала сними одну из прежних отметок.");
      return;
    }
    const updated = LaidDupPlan.withDeloadWeek(cycle, rawWeek, enable);
    if (!updated.length) return;
    setBusy(true);
    let saved = 0;
    try {
      for (const r of updated) {
        await onSave(r);
        saved++;
      }
      const oldLength = LaidDupPlan.totalWeeks(previous);
      const newLength = LaidDupPlan.totalWeeks(LaidDupPlan.cyclePeriodization(updated));
      const change = oldLength !== newLength ? ` Длина цикла: ${oldLength} → ${newLength} нед.` : "";
      setNotice(
        (enable ? `Неделя ${rawWeek + 1} отмечена как разгрузочная.`
          : `Отметка разгрузки снята с недели ${rawWeek + 1}.`) + change,
      );
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Не удалось обновить разгрузочную неделю";
      setError(saved ? `${reason} Сохранено ${saved} из ${updated.length} дней цикла.` : reason);
    } finally {
      setBusy(false);
    }
  }

  async function rewindLaidCycleStart(cycle: Routine[], newStartMonday: string, targetWeekNumber: number) {
    const updated = LaidDupPlan.rewindCycleStart(cycle, newStartMonday);
    if (!updated.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const r of updated) await onSave(r);
      setNotice(`Старт цикла сдвинут после паузы: текущая неделя возвращена на неделю ${targetWeekNumber}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сдвинуть старт цикла");
    } finally {
      setBusy(false);
    }
  }

  return {
    saveLaidWeekdays,
    saveLaidSubstitutions,
    applyTmAutoreg,
    recalc,
    graduateLaidCalibration,
    upgradeLaidCycleToV2,
    upgradeLaidCycleToV3,
    toggleLaidDeloadWeek,
    rewindLaidCycleStart,
  };
}
