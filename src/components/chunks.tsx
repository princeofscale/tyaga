import type { ComponentType } from "react";
import { lazyChunk } from "./lazyChunk";

function lazyNamed<P extends object>(
  load: () => Promise<ComponentType<P>>,
  title: string,
) {
  return lazyChunk<P>(() => load().then((Component) => ({ default: Component })), title);
}

async function withStyles<T>(
  load: () => Promise<T>,
  styles: ReadonlyArray<() => Promise<unknown>>,
): Promise<T> {
  const [mod] = await Promise.all([load(), ...styles.map((s) => s())]);
  return mod;
}

const toolsStyles = () => import("../styles/tools-modals.css");
const workoutStyles = () => import("../styles/workout.css");
const exerciseLibraryStyles = () => import("../styles/exercise-library.css");

/** Все отдельно загружаемые экраны и модальные инструменты. Каждый при отказе показывает «Повторить», а не роняет приложение. */
export const WorkoutView = lazyChunk(
  () => withStyles(() => import("./WorkoutView"), [workoutStyles]),
  "Экран тренировки не загрузился",
);
export const ExerciseLibrary = lazyChunk(
  () => withStyles(() => import("./ExerciseLibrary"), [exerciseLibraryStyles, toolsStyles]),
  "Каталог не загрузился",
);
export const AnatomyExplorer = lazyChunk(
  () => withStyles(() => import("./AnatomyExplorer"), [toolsStyles]),
  "Атлас не загрузился",
);
export const ProgramsScreen = lazyChunk(() => import("./ProgramsScreen"), "Программы не загрузились");
export const FriendsScreen = lazyChunk(() => import("./FriendsScreen"), "Напарники не загрузились");
export const PersonalExerciseEditor = lazyChunk(
  () => withStyles(() => import("./PersonalExerciseEditor"), [toolsStyles]),
  "Редактор не загрузился",
);
export const HistoryImporter = lazyChunk(
  () => withStyles(() => import("./HistoryImporter"), [toolsStyles]),
  "Импорт не загрузился",
);
export const AppleHealthPanel = lazyChunk(() => import("./AppleHealthPanel"), "Показатели часов не загрузились");
export const CloudSyncPanel = lazyChunk(() => import("./CloudSyncPanel"), "Облако не загрузилось");
export const WorkoutDetailModal = lazyChunk(
  () => withStyles(() => import("./WorkoutDetailModal"), [workoutStyles, toolsStyles]),
  "Окно тренировки не загрузилось",
);
export const ProgressScreen = lazyChunk(
  () => withStyles(() => import("../features/progress/ProgressScreen"), [toolsStyles]),
  "Раздел прогресса не загрузился",
);
export const HistoryScreen = lazyChunk(
  () =>
    withStyles(() => import("../features/history/HistoryScreen"), [
      workoutStyles,
      toolsStyles,
    ]),
  "История не загрузилась",
);
export const SupplementsScreen = lazyChunk(() => import("./SupplementsScreen"), "Добавки не загрузились");
export const PlateCalculator = lazyChunk(
  () => withStyles(() => import("./PlateCalculator"), [toolsStyles]),
  "Калькулятор блинов не загрузился",
);
export const OneRepMaxCalculator = lazyChunk(
  () => withStyles(() => import("./OneRepMaxCalculator"), [toolsStyles]),
  "Калькулятор 1ПМ не загрузился",
);
export const MachineManager = lazyChunk(
  () => withStyles(() => import("./MachineManager"), [toolsStyles]),
  "Тренажёры не загрузились",
);
export const RestNotificationSettings = lazyChunk(() => import("./RestNotificationSettings"), "Уведомления не загрузились");
export const AccountProfileForm = lazyNamed(
  () =>
    withStyles(() => import("./AccountProfileForm").then((m) => m.AccountProfileForm), [toolsStyles]),
  "Профиль не загрузился",
);
export const BodyweightModal = lazyNamed(
  () => import("./BodyweightModal").then((m) => m.BodyweightModal),
  "Журнал веса не загрузился",
);
export const DeloadModal = lazyNamed(
  () => withStyles(() => import("./DeloadModal").then((m) => m.DeloadModal), [toolsStyles]),
  "Разгрузочная неделя не загрузилась",
);
export const WarmupModal = lazyNamed(
  () => withStyles(() => import("./WarmupModal").then((m) => m.WarmupModal), [toolsStyles]),
  "Разминочная лесенка не загрузилась",
);
export const IosInstallPrompt = lazyNamed(
  () => withStyles(() => import("./IosInstallPrompt").then((m) => m.IosInstallPrompt), [toolsStyles]),
  "Инструкция не загрузилась",
);
export const VolumeLandmarksModal = lazyNamed(
  () =>
    withStyles(() => import("./VolumeLandmarksModal").then((m) => m.VolumeLandmarksModal), [
      toolsStyles,
    ]),
  "Ориентиры объёма не загрузились",
);
export const AppModals = lazyNamed(
  () =>
    withStyles(() => import("../features/modals/AppModals").then((m) => m.AppModals), [
      toolsStyles,
    ]),
  "Окно не загрузилось",
);

export const AthletePage = lazyChunk(
  () => import("../features/profile/AthletePage"),
  "Профиль не загрузился",
);
