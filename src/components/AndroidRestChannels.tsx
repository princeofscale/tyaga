import { restTimerService, type RestSettingsKind, type RestTimerState } from "../services/RestTimerService";

interface Props {
  state: RestTimerState;
  lockSets: boolean;
  busy: boolean;
  onToggle: () => void;
  onError: (message: string) => void;
}

/** Android app permission, per-channel importance and the user's lock-screen consent are different. */
export function AndroidRestChannels({ state, lockSets, busy, onToggle, onError }: Props) {
  const allowed = state.notificationsAllowed ?? state.permission;
  const canRecord = state.enabled && allowed && state.lockChannelEnabled !== false;
  const open = (kind: RestSettingsKind) => {
    onError("");
    void restTimerService.openSettings(kind).catch((e) => onError(e instanceof Error ? e.message : "Открой настройки уведомлений телефона"));
  };
  return (
    <div className="android-rest-channels">
      <section aria-label="Сигнал в фоне">
        <strong>Отдых между подходами</strong>
        <p role="status">{state.restChannelEnabled === false ? "Канал отдыха выключен в Android"
          : !allowed || !state.enabled ? "Фоновый сигнал выключен"
          : "Уведомления отдыха разрешены"}</p>
        {state.restSound !== undefined && state.restVibration !== undefined && (
          <p>Звук: {state.restSound ? "вкл." : "выкл."} · Вибрация: {state.restVibration ? "вкл." : "выкл."}</p>
        )}
        <p>В фоне звук и вибрацию задаёт Android. Беззвучный режим и «Не беспокоить» могут заглушить сигнал. В приложении настройки отдельные.</p>
        <button type="button" className="button secondary" onClick={() => open("restChannel")}>
          Звук и вибрация в Android
        </button>
      </section>
      {state.lockSetsSupported && (
        <section className="lock-set-settings" aria-label="Запись подходов">
          <label>
            <input type="checkbox" checked={lockSets} disabled={busy || (!lockSets && !canRecord)} onChange={onToggle} />
            Подходы на экране блокировки
          </label>
          <p role="status">{state.lockChannelEnabled === false ? "Канал записи выключен в Android"
            : !allowed || !state.enabled ? "Сначала включи уведомления"
            : lockSets ? "Карточка активной тренировки включена" : "Запись с экрана блокировки выключена"}</p>
          <p>На экране будут видны упражнение, вес и повторы. Другой человек с телефоном тоже сможет нажать «Подход выполнен». Разреши показ содержимого уведомлений в Android.</p>
          {lockSets && <p>Сначала заполни подход. Кнопка «Подход выполнен» запустит отсчёт отдыха вместо времени тренировки. До передачи отметки в приложение её можно отменить на карточке. После открытия сними отметку в тренировке.</p>}
          {state.lockChannelEnabled !== undefined && (
            <button type="button" className="button secondary" onClick={() => open("lockChannel")}>
              Канал записи подходов
            </button>
          )}
        </section>
      )}
    </div>
  );
}
