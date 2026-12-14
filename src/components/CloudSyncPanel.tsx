import { useEffect, useId, useState, type FormEvent } from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { api } from "../services/ApiClient";
import { quantity } from "../lib/quantity";
import { saveFile } from "../lib/saveFile";
import { CLOUD_URL, cloudStatus, connectCloud, disconnectCloud, syncCloud } from "../device/cloudSync";
import type { CloudMode } from "../device/JournalCloud";
import Modal from "./Modal";
import "./cloud-sync-panel.css";

function NewRecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const close = () => {
    if (!confirmed) {
      setNotice("Сначала запиши код и подтверди, что сохранил его.");
      return false;
    }
    onDone();
  };
  return (
    <Modal title="Новый код восстановления" onClose={close}>
      <p>Код показывается один раз. Сохрани его отдельно от пароля. Предыдущий код больше не действует.</p>
      <code className="recovery-code cloud-code">{code}</code>
      <button type="button" className="button secondary" onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setNotice("Код скопирован. Перенеси его в защищённое место.");
        } catch { setNotice("Выдели и скопируй код вручную."); }
      }}>Скопировать код</button>
      <label className="cloud-consent">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>Я сохранил код</span>
      </label>
      {notice && <p role="status">{notice}</p>}
      <button type="button" className="button primary" disabled={!confirmed} onClick={close}>Готово</button>
    </Modal>
  );
}

/** Android only: link a local journal, or restore access to its original account. */
export default function CloudSyncPanel({ displayName, workoutCount, initialMode = "login" }: {
  displayName: string;
  workoutCount: number;
  initialMode?: "login" | "recover";
}) {
  const titleId = useId();
  const [status, setStatus] = useState(cloudStatus);
  const [mode, setMode] = useState<CloudMode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [savedEdits, setSavedEdits] = useState(0);
  const { lastSyncAt, kind } = status;
  const connected = !!status.email;
  useEffect(() => {
    if (!connected) return;
    let live = true;
    api<{ records: unknown[] }>("/api/sync/recovery").then(({ records }) => {
      if (live) setSavedEdits(records.length);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [connected, lastSyncAt]);
  const exportSavedEdits = async () => {
    try {
      const { records } = await api<{ records: unknown[] }>("/api/sync/recovery");
      await saveFile("tyaga-conflicts.json", JSON.stringify({ format: "tyaga-sync-recovery", records }, null, 2));
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось выгрузить сохранённые правки"); }
  };
  useEffect(() => {
    const refresh = () => setStatus(cloudStatus());
    window.addEventListener("tyaga:cloud", refresh);
    refresh();
    return () => window.removeEventListener("tyaga:cloud", refresh);
  }, []);
  if (!CLOUD_URL) return null;
  const select = (next: CloudMode) => {
    setError("");
    setConsent(false);
    setMode(next);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !consent) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await connectCloud(mode, email, String(form.get("password")), displayName,
        mode === "recover" ? String(form.get("recoveryCode")) : undefined, setRecoveryCode);
      setConsent(false);
      setEmail("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось подключить облако");
    } finally { setBusy(false); }
  };
  return (
    <section className="cloud-panel cloud-phone" aria-labelledby={titleId}>
      <h3 id={titleId}><Cloud size={18} aria-hidden="true" /> Облако</h3>
      {connected ? (
        <>
          <p>Аккаунт: <b>{status.email}</b></p>
          <p className={kind === "error" ? "inline-error" : "tiny"} role={kind === "error" ? "alert" : "status"}>
            {status.message}
          </p>
          <div className="cloud-actions">
            <button type="button" className="button secondary" disabled={kind === "syncing"} onClick={() => void syncCloud()}>
              <RefreshCw size={16} aria-hidden="true" /> {kind === "error" ? "Повторить синхронизацию" : "Синхронизировать"}
            </button>
            <button type="button" className="text-button" onClick={() => {
              select("login");
              setEmail(status.email ?? "");
              disconnectCloud();
            }}>
              <CloudOff size={16} aria-hidden="true" /> Отключить
            </button>
          </div>
          <p>После отключения журнал останется на телефоне. Подключить его снова можно только к этому аккаунту.</p>
          {savedEdits > 0 && (
            <aside className="inline-error" role="alert">
              <b>Сохранены прежние версии тренировок: {savedEdits}</b>
              <p>В журнале — облачная версия. Выгрузи прежние правки в JSON, чтобы перенести нужные подходы или заметки вручную. Это не файл импорта Тяги.</p>
              <button type="button" className="button secondary" onClick={() => void exportSavedEdits()}>Выгрузить сохранённые правки</button>
            </aside>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </>
      ) : (
        <>
          {kind === "error" && <p role="alert" className="inline-error">{status.message}</p>}
          {status.reauth && mode === "recover" && <p>Проверь адрес перед восстановлением: <b style={{ overflowWrap: "anywhere" }}>{CLOUD_URL}</b>.</p>}
          {mode === "recover" ? (
            <p>Введи почту и сохранённый код. После смены пароля старый код перестанет действовать, остальные устройства выйдут из облака.</p>
          ) : (
            <>
              <p>Без облака записи хранятся на телефоне. Перед удалением приложения сохрани копию: «Ещё → Резервная копия».</p>
              {status.reauth ? (
                <p>Проверь адрес перед входом: <b style={{ overflowWrap: "anywhere" }}>{CLOUD_URL}</b>. Если ты его не узнаёшь, оставь журнал на телефоне и не вводи пароль.</p>
              ) : (
                <div className="segmented account-tabs">
                  {(["login", "register"] as const).map((id) => (
                    <button type="button" key={id} disabled={busy} className={mode === id ? "active" : ""}
                      aria-pressed={mode === id} onClick={() => select(id)}>
                      {id === "login" ? "Вход" : "Новый аккаунт"}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          <form key={mode} className="account-form" onSubmit={submit}>
            <label>
              Почта
              <input name="email" type="email" autoComplete="username" autoCapitalize="none" maxLength={254}
                disabled={busy} required value={email} onChange={(e) => { setEmail(e.target.value); setConsent(false); }} />
            </label>
            {mode === "recover" && <label>
              Код восстановления
              <input name="recoveryCode" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={64} disabled={busy} />
            </label>}
            <label>
              {mode === "recover" ? "Новый пароль" : "Пароль"}
              <input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder="Не менее 10 символов" minLength={10} maxLength={128} required disabled={busy} />
            </label>
            <label className="cloud-consent">
              <input type="checkbox" disabled={busy} required checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>
                Это мой аккаунт{email.trim() && <>: <b>{email.trim()}</b></>}. На телефоне — {quantity(workoutCount, "тренировка", "тренировки", "тренировок")}.
                Разрешаю объединить журнал телефона с облачным. Сменить привязку нельзя.
              </span>
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="button primary" disabled={busy || !consent}>
              {busy ? "Подключаем…" : mode === "recover" ? "Установить пароль" : mode === "login" ? (status.reauth ? "Войти в облако снова" : "Войти в облако") : "Создать аккаунт"}
            </button>
          </form>
          {mode !== "register" && <button type="button" className="text-button" disabled={busy}
            onClick={() => select(mode === "recover" ? "login" : "recover")}>
            {mode === "recover" ? "Вернуться ко входу" : "Забыл пароль"}
          </button>}
        </>
      )}
      {busy && mode !== "login" && !recoveryCode && (
        <Modal title="Подключаем облако" onClose={() => false}>
          <p role="status">Дождись ответа. Сейчас появится новый код восстановления. Сохрани его, прежде чем закрыть окно.</p>
        </Modal>
      )}
      {recoveryCode && <NewRecoveryCode code={recoveryCode} onDone={() => setRecoveryCode("")} />}
    </section>
  );
}
