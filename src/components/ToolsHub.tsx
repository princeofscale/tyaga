import {
  Dumbbell,
  Flame,
  Pill,
  Scale,
  Target,
  BatteryCharging,
  Settings2,
  ChevronRight,
  Archive,
  Bell,
  Smartphone,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { deviceJournal, deviceSections, type DeviceSection } from "../features/navigation/journalNavigation";

export type ToolId =
  "backup" | "plate" | "orm" | "bodyweight" | "warmup" | "deload" | "supplements" | "rest_notifications" | "settings";

const groups = [
  {
    title: "В зале",
    items: [
      { id: "plate", name: "Калькулятор блинов", hint: "Вес на каждую сторону", icon: Dumbbell },
      { id: "warmup", name: "Разминочная лесенка", hint: "Подходы до рабочего веса", icon: Flame },
      { id: "orm", name: "Калькулятор 1ПМ", hint: "Максимум на одно повторение", icon: Target },
    ],
  },
  {
    title: "Режим и восстановление",
    items: [
      { id: "bodyweight", name: "Вес тела и тренд", hint: "Замеры и синхронизация", icon: Scale },
      { id: "supplements", name: "Добавки", hint: "График приёма и отметки", icon: Pill },
      {
        id: "deload",
        name: "Разгрузочная неделя",
        hint: "Снижение рабочей нагрузки",
        icon: BatteryCharging,
      },
    ],
  },
  {
    title: "Настройки",
    items: [
      { id: "settings", name: "Мои цели", hint: "Мышцы, отдых и часовой пояс", icon: Settings2 },
      {
        id: "rest_notifications",
        name: "Уведомления отдыха",
        hint: "Push-сигнал на телефон",
        icon: Bell,
      },
      { id: "backup", name: "Резервная копия", hint: "Экспорт и восстановление данных", icon: Archive },
    ],
  },
] as const;

export default function ToolsHub({ onChoose, onNavigate, onDeviceSettings }: {
  onChoose: (id: ToolId) => void;
  onNavigate?: (view: DeviceSection) => void;
  onDeviceSettings?: () => void;
}) {
  const reduced = useReducedMotion();
  const showSections = deviceJournal && onNavigate;
  return (
    <div className="tools-hub">
      {showSections && (
        <nav className="device-sections" aria-label="Другие разделы">
          {deviceSections.map((item) => (
            <button type="button" key={item.id} onClick={() => onNavigate(item.id)}>
              <item.icon size={20} aria-hidden="true" />
              <b>{item.label}</b>
            </button>
          ))}
          {onDeviceSettings && (
            <button type="button" onClick={onDeviceSettings}>
              <Smartphone size={20} aria-hidden="true" />
              <b>Телефон и данные</b>
            </button>
          )}
        </nav>
      )}
      {groups.map((group) => (
        <section key={group.title}>
          <h3>{group.title}</h3>
          {group.items.filter((item) => !showSections || item.id !== "supplements").map((item) => (
            <m.button
              key={item.id}
              className={`tool-${item.id}`}
              type="button"
              whileTap={reduced ? undefined : { scale: 0.985 }}
              onClick={() => onChoose(item.id)}
            >
              <item.icon size={20} aria-hidden="true" />
              <span>
                <b>{item.name}</b>
                <small>{item.hint}</small>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </m.button>
          ))}
        </section>
      ))}
    </div>
  );
}
