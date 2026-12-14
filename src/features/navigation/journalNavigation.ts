import { BarChart3, CalendarDays, CircleUserRound, Dumbbell, History, House, LayoutGrid, Pill, Play, Users } from "lucide-react";

export const deviceJournal = import.meta.env?.MODE === "device";

const today = { id: "overview", label: "Сегодня", icon: House } as const;
const history = { id: "history", label: "История", icon: History } as const;
const progress = { id: "progress", label: "Прогресс", icon: BarChart3 } as const;
const programs = { id: "programs", label: "Программы", icon: CalendarDays } as const;
const library = { id: "library", label: "Упражнения", icon: Dumbbell } as const;
const friends = { id: "friends", label: "Друзья", icon: Users } as const;

export const browserTabs = [today, history, progress, programs, library, friends] as const;
export const deviceTabs = [
  today,
  history,
  { id: "workout", label: "Тренировка", icon: Play },
  progress,
  { id: "more", label: "Ещё", icon: LayoutGrid },
] as const;
export const deviceSections = [
  programs,
  library,
  friends,
  { id: "profile", label: "Мой профиль", icon: CircleUserRound },
  { id: "supplements", label: "Добавки", icon: Pill },
] as const;
export type DeviceSection = (typeof deviceSections)[number]["id"];
