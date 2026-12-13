import { useSyncExternalStore } from "react";
import { ChevronDown, Eye, LockKeyhole } from "lucide-react";
import { CLOUD_URL, cloudState } from "../../device/cloudSync";
import { offlineSnapshot } from "../../lib/offlineSnapshot";

const device = import.meta.env?.MODE === "device";

function canSyncToFriends() {
  if (!device) return true;
  const cloud = cloudState();
  return Boolean(CLOUD_URL && cloud?.token && (!cloud.accountId || cloud.accountId === offlineSnapshot.session()?.id));
}

function subscribe(notify: () => void) {
  if (!device) return () => {};
  window.addEventListener("tyaga:cloud", notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener("tyaga:cloud", notify);
    window.removeEventListener("storage", notify);
  };
}

/** Explains the existing Friends API audience before saving, without changing access or save behavior. */
export function WorkoutVisibilityDisclosure({ id }: { id: string }) {
  const withCloud = useSyncExternalStore(subscribe, canSyncToFriends, () => !device);
  if (!withCloud) {
    return (
      <p className="workout-visibility-local" id={id}>
        <LockKeyhole size={16} aria-hidden="true" />
        Пока облако не подключено, запись видна только на этом устройстве.
      </p>
    );
  }
  return (
    <details className="workout-visibility">
      <summary id={id}>
        <Eye size={16} aria-hidden="true" />
        <span>
          <strong>Подтверждённые друзья</strong>
          <small>После синхронизации: название, дата и результаты</small>
        </span>
        <ChevronDown className="workout-visibility-chevron" size={16} aria-hidden="true" />
      </summary>
      <div className="workout-visibility-details">
        <p>Другим людям запись недоступна. В профиле доступны последние 20 тренировок; в ленте могут появиться записи за последние 30 дней.</p>
        <dl>
          <dt>В сводке</dt>
          <dd>Имя профиля, название тренировки, дата, длительность, число рабочих подходов, тоннаж и число респектов.</dd>
          <dt>В деталях</dt>
          <dd>Названия упражнений с выполненными подходами, группы мышц и расчётные показатели. В подходах видны вес или помощь, повторы или время, RIR, тип и сторона, если указаны.</dd>
          <dt>Останутся личными</dt>
          <dd>Заметки тренировки и вес тела.</dd>
        </dl>
      </div>
    </details>
  );
}
