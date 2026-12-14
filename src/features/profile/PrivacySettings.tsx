import { useEffect, useState } from "react";
import { Check, ShieldCheck } from "lucide-react";
import type { ProfilePrivacy } from "../../domain/FriendsService";
import { friendsApi } from "../../services/FriendsApi";
import Modal from "../../components/Modal";

const options: [keyof ProfilePrivacy, string, string][] = [
  [
    "publicLink",
    "Профиль по ссылке",
    "Гостям видно только имя. Если выключить, карточка останется доступна друзьям и участникам текущих заявок.",
  ],
  [
    "acceptRequests",
    "Заявки в друзья",
    "Новые заявки по ссылке и коду. Старые можно принять или отклонить отдельно.",
  ],
  [
    "shareHistory",
    "Журнал для друзей",
    "Тренировки, подходы, тоннаж и недельная статистика. Без личных заметок и веса тела.",
  ],
  ["sharePresence", "Статус «В зале»", "Друзья увидят, когда ты тренируешься."],
  [
    "shareFocus",
    "Детали тренировки",
    "Показывать друзьям упражнение из каталога, прогресс подходов и отметку зала.",
  ],
];
export default function PrivacySettings({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (value: ProfilePrivacy) => void;
}) {
  const [form, setForm] = useState<ProfilePrivacy>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    friendsApi
      .request<ProfilePrivacy>(
        "/api/friends/privacy",
        "GET",
        undefined,
        controller.signal,
      )
      .then((result) => {
        if (!controller.signal.aborted) setForm(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [retry]);
  async function save() {
    if (!form || busy) return;
    setBusy(true);
    setError("");
    try {
      onSaved(
        await friendsApi.request<ProfilePrivacy>(
          "/api/friends/privacy",
          "PUT",
          form,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Конфиденциальность"
      onClose={() => (busy ? false : onClose())}
    >
      <div className="profile-privacy">
        {form ? (
          <>
            {options.map(([key, title, description]) => {
              const locked = key === "shareFocus" && !form.sharePresence;
              return (
                <button
                  type="button"
                  role="switch"
                  aria-label={title}
                  aria-checked={form[key] && !locked}
                  disabled={locked || busy}
                  key={key}
                  onClick={() => setForm({ ...form, [key]: !form[key] })}
                >
                  <span>
                    {title}
                    <small>{description}</small>
                  </span>
                  <i aria-hidden="true" />
                </button>
              );
            })}
            <p>
              <ShieldCheck size={18} />
              Прямые приглашения в комнаты и участие в челленджах настраиваются
              отдельно.
            </p>
            <button
              className="button primary"
              type="button"
              disabled={busy}
              onClick={() => void save()}
            >
              <Check size={18} />
              {busy ? "Сохраняем…" : "Сохранить настройки"}
            </button>
          </>
        ) : error ? (
          <button
            className="button secondary"
            onClick={() => {
              setError("");
              setRetry(retry + 1);
            }}
          >
            Повторить
          </button>
        ) : (
          <p role="status">Загружаем настройки…</p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
