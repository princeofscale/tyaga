import { useState } from "react";
import type { RecoveryPlan } from "./deviceStartup";

export default function DeviceRecovery({ plan, onReady }: { plan: RecoveryPlan; onReady: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const proceed = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    try {
      await plan.continue();
      onReady();
    } catch { setFailed(true); setBusy(false); }
  };
  return <main className="account-loading auth-loading steel-auth-loading">
    <h1>Журнал не открылся</h1>
    <p role="alert">{plan.keepDatabase
      ? "Данные на телефоне относятся к разным профилям. Объединять их автоматически небезопасно."
      : "Не удалось найти целый журнал, но на телефоне остались данные. Не очищай хранилище приложения."}</p>
    <p>Проверь свободное место и повтори запуск. Облако пока отключено.</p>
    <button type="button" className="button primary" disabled={busy} onClick={() => location.reload()}>Повторить запуск</button>
    {failed ? <p role="alert">Не удалось изолировать данные. Освободи место и повтори запуск.</p> : confirm ? <>
      <p>{plan.keepDatabase
        ? "Откроется профиль из базы телефона. Данные с неподтверждённым владельцем останутся отдельно и не появятся в журнале."
        : "Откроется пустой журнал. Прежние данные останутся отдельно на телефоне, но не будут видны в новом профиле. Восстанови свою копию в «Ещё → Резервная копия» или войди в своё облако."}</p>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void proceed()}>
        {busy ? "Открываем…" : plan.keepDatabase ? "Открыть профиль из базы" : "Создать отдельный журнал"}
      </button>
      <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(false)}>Отмена</button>
    </> : <button type="button" className="button secondary" onClick={() => setConfirm(true)}>
      {plan.keepDatabase ? "Открыть без объединения" : "Восстановить в отдельном журнале"}
    </button>}
  </main>;
}
