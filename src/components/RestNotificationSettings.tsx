import { useEffect, useState } from "react";
import { Bell, Send } from "lucide-react";
import {
  lockSetPreference,
  restTimerService,
  type RestTimerState,
} from "../services/RestTimerService";
import { useAndroidApkAvailable } from "../lib/androidApk";
import { AndroidRestChannels } from "./AndroidRestChannels";

export default function RestNotificationSettings({ accountId }: { accountId: string }) {
  const [lockSets, setLockSets] = useState(() => lockSetPreference.enabled(accountId));
  const toggleLockSets = async () => {
    setBusy(true);
    setError("");
    try {
      lockSetPreference.set(accountId, !lockSets);
      setLockSets(!lockSets);
      if (lockSets) await restTimerService.clearLockSets({ accountId, keepRest: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось изменить настройку экрана блокировки");
    } finally {
      window.dispatchEvent(new Event("tyaga:rest-settings"));
      setBusy(false);
    }
  };
  const apkAvailable = useAndroidApkAvailable();
  const [state, setState] = useState<RestTimerState | null>(null);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const read = () =>
      void restTimerService
        .read()
        .then(setState)
        .catch((e) => setError((e as Error).message));
    read();
    document.addEventListener("visibilitychange", read);
    navigator.serviceWorker?.addEventListener("controllerchange", read);
    window.addEventListener("tyaga:rest-settings", read);
    return () => {
      document.removeEventListener("visibilitychange", read);
      navigator.serviceWorker?.removeEventListener("controllerchange", read);
      window.removeEventListener("tyaga:rest-settings", read);
    };
  }, []);

  const toggle = async (reconnect = false) => {
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      setState(
        await (state?.enabled && !reconnect
          ? restTimerService.disable()
          : restTimerService.enable()),
      );
      window.dispatchEvent(new Event("tyaga:rest-settings"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      const res = await restTimerService.sendTest();
      if (!res.delivered) throw new Error("Уведомление не отправлено. Проверь разрешения телефона или браузера.");
      setStatusMessage(
        res.channel === "web-push"
          ? "Тестовый push отправлен через сервер на это устройство."
          : res.channel === "web-local"
            ? "Тест вкладки отправлен. Он не проверяет фоновый push."
            : "Проверка отправлена в канал отдыха. Карточку подходов она не проверяет.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isAndroidChannel = state?.supported && (state.channel === "android" || (!state.channel && !state.pushSubscribed));
  const isWebPush = state?.supported && state.channel === "web-push";
  const isWebLocal = state?.supported && state.channel === "web-local";

  return (
    <div className="rest-notification-settings">
      <Bell size={30} />
      {!state ? (
        <p role="status">Проверяем уведомления…</p>
      ) : !state.supported ? (
        <>
          <p>
            Этот браузер не поддерживает Web-уведомления. На Android можно установить APK-приложение
            с точным фоновым таймером, а на iPhone — открыть сайт через «На экран Домой» (iOS 16.4+).
          </p>
          {apkAvailable ? (
            <a className="button primary" href="/tyaga.apk" download>
              Скачать приложение для Android
            </a>
          ) : null}
        </>
      ) : (
        <>
          <p>
            {isWebPush
              ? "Web Push подключён. При наличии сети уведомление придёт, даже если ты открыл другое приложение или заблокировал экран."
              : isWebLocal
                ? "Фоновый push не подключён. Пока вкладка работает, она может подать сигнал, но телефон может её приостановить. Для фоновых уведомлений нужен сайт по HTTPS и поддержка Web Push; на iPhone открой сайт с экрана «Домой»."
                : "Таймер работает без интернета. В уведомлении можно добавить 30 секунд или вернуться к тренировке."}
          </p>
          <p role="status">
            {isAndroidChannel && state.notificationsAllowed === false ? "Нет разрешения Android на уведомления"
              : state.enabled && (state.notificationsAllowed ?? state.permission)
                ? "Уведомления включены" : "Уведомления выключены"}
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void toggle()}
          >
            {state.enabled ? "Выключить уведомления" : "Включить уведомления"}
          </button>
          {isAndroidChannel && (
            <AndroidRestChannels state={state} lockSets={lockSets} busy={busy} onToggle={() => void toggleLockSets()}
              onError={setError} />
          )}
          {(isWebLocal || isWebPush) && (
            state.lockSetsSupported && state.lockChannelEnabled !== false ? (
              <section className="lock-set-settings" aria-label="Запись подходов">
                <label>
                  <input type="checkbox" checked={lockSets} disabled={busy || (!lockSets && !state.enabled)} onChange={() => void toggleLockSets()} />
                  Подходы на экране блокировки
                </label>
                <p role="status">{!state.enabled ? "Сначала включи уведомления" : lockSets
                  ? "Заполни подход заранее. Нажми «Подход выполнен» в уведомлении — начнётся отдых."
                  : "Упражнение, вес и повторы будут видны в уведомлении. Отметить подход сможет и другой человек с телефоном."}</p>
                <p>Разверни уведомление, чтобы увидеть кнопку. Браузер или телефон может потребовать разблокировку. Вместо обратного отсчёта сайт показывает время окончания отдыха.</p>
              </section>
            ) : <p className="tiny">Здесь доступны напоминания без кнопки подхода. Для записи с экрана блокировки нужен браузер с кнопками в уведомлениях или приложение Android.</p>
          )}
          {state.enabled && isWebLocal ? (
            <button type="button" className="button secondary" disabled={busy} onClick={() => void toggle(true)}>
              Подключить фоновый push
            </button>
          ) : null}
          {state.enabled && state.permission ? (
            <button
              type="button"
              className="button secondary rest-test-btn"
              disabled={busy}
              onClick={() => void sendTest()}
            >
              <Send size={15} aria-hidden="true" />
              Проверить уведомление
            </button>
          ) : null}
          {statusMessage ? (
            <p className="tiny" role="status">
              {statusMessage}
            </p>
          ) : null}
          {isAndroidChannel && !(state.notificationsAllowed ?? state.permission) ? (
            <button
              className="text-button"
              onClick={() =>
                void restTimerService
                  .openSettings("notifications")
                  .catch((e) => setError((e as Error).message))
              }
            >
              Настройки уведомлений телефона
            </button>
          ) : null}
          {isAndroidChannel && !state.exact ? (
            <>
              <p className="tiny">
                Для своевременного сигнала разреши точный таймер. Без разрешения
                Android может задержать уведомление.
              </p>
              <button
                className="button secondary"
                onClick={() =>
                  void restTimerService
                    .openSettings("exact")
                    .catch((e) => setError((e as Error).message))
                }
              >
                Разрешить точный таймер
              </button>
            </>
          ) : null}
          {!isAndroidChannel && apkAvailable ? (
            <a className="text-button" href="/tyaga.apk" download>
              Скачать приложение для Android (APK)
            </a>
          ) : null}
        </>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
