import { Suspense } from "react";
import { BatteryMedium, FileUp, Save } from "lucide-react";
import { setPowerSaver, usePowerSaver } from "../device/powerSaver";
import { CloudSyncPanel } from "./chunks";

export function DeviceSettings({ displayName, workoutCount, onOpen }: {
  displayName: string;
  workoutCount: number;
  onOpen: (panel: "backup" | "restore") => void;
}) {
  const saver = usePowerSaver();
  return <div className="device-settings">
    <section aria-label="Резервная копия">
      <button className="button secondary" onClick={() => onOpen("restore")}>
        <FileUp size={18} aria-hidden="true" />Восстановить из файла
      </button>
      <button className="button secondary" onClick={() => onOpen("backup")}>
        <Save size={18} aria-hidden="true" />Создать резервную копию
      </button>
    </section>
    <Suspense fallback={<p role="status">Открываем настройки облака…</p>}>
      <CloudSyncPanel displayName={displayName} workoutCount={workoutCount} />
    </Suspense>
    <section aria-label="Батарея">
      <label>
        <BatteryMedium size={20} aria-hidden="true" />
        <b>Экономия заряда</b>
        <input type="checkbox" role="switch" checked={saver} onChange={(event) => setPowerSaver(event.target.checked)} />
      </label>
      <p className="tiny">Меньше анимаций, экран может погаснуть во время тренировки. Таймер продолжает считать отдых.</p>
    </section>
  </div>;
}
