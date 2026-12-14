const key = "tyaga_gym_actions_v1";
export const weightSteps = [0.5, 1, 1.25, 2, 2.5, 5, 10];
export const repSteps = [1, 2, 5];
export const timeSteps = [5, 10, 15, 30];

// Настройки интерфейса на этом устройстве. Не подменяют шаг снаряда в расчётах прогрессии.
export type GymActionSettings = {
  weightStep: number | null;
  repStep: number;
  timeStep: number;
  showWeight: boolean;
  showReps: boolean;
  showRir: boolean;
};

export function readGymActions(): GymActionSettings {
  let saved: Partial<GymActionSettings> = {};
  try { saved = JSON.parse(localStorage.getItem(key) ?? "{}") ?? {}; }
  catch { /* Пустое, недоступное или повреждённое хранилище. */ }
  return {
    weightStep: saved.weightStep && weightSteps.includes(saved.weightStep) ? saved.weightStep : null,
    repStep: saved.repStep && repSteps.includes(saved.repStep) ? saved.repStep : 1,
    timeStep: saved.timeStep && timeSteps.includes(saved.timeStep) ? saved.timeStep : 5,
    showWeight: saved.showWeight !== false,
    showReps: saved.showReps !== false,
    showRir: saved.showRir !== false,
  };
}

export function writeGymActions(value: GymActionSettings) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Если запись заблокирована, остаётся выбор в текущем сеансе. */ }
}

export function gymDeltas(step: number, timed = false) {
  const large = timed && step === 5 ? 15 : step * 2;
  return [-large, -step, step, large];
}
