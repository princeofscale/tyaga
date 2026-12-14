import { useState } from "react";
import { useProfileRefresh } from "./useProfileRefresh";
import { ArrowRight, LockKeyhole, UserPlus } from "lucide-react";
import { m } from "motion/react";
import type { ProfileCard } from "../../domain/FriendsService";
import { api, ApiError } from "../../services/ApiClient";
import plate from "../../assets/tyaga-plate.webp";
import "./athlete.css";

export default function GuestProfile({
  id,
  onLogin,
}: {
  id: string;
  onLogin: () => void;
}) {
  const [card, setCard] = useState<ProfileCard>();
  const [error, setError] = useState("");
  useProfileRefresh(id, async (signal) => {
    try {
      const data = await api<ProfileCard>(
        `/api/profiles/${encodeURIComponent(id)}`,
        "GET",
        undefined,
        signal,
      );
      if (signal.aborted) return;
      setCard(data);
      setError("");
    } catch (e) {
      if (signal.aborted) return;
      setCard(undefined);
      setError(
        e instanceof ApiError && e.status === 404
          ? "Профиль закрыт или ссылка устарела. Если вы друзья, войди в аккаунт."
          : "Не удалось загрузить профиль. Проверь подключение.",
      );
    }
  });
  return (
    <main className="ath-guest">
      <m.section
        className="ath-page"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
      >
        <div className="ath-cover">
          <div className="ath-banner">
            <img src={plate} alt="" />
            <span>Тяга</span>
          </div>
          <div className="ath-identity">
            <div className="ath-avatar" aria-hidden="true">
              {card ? (
                Array.from(card.displayName)[0]?.toUpperCase()
              ) : (
                <LockKeyhole />
              )}
            </div>
            <div className="ath-name">
              {card ? (
                <>
                  <h1>{card.displayName}</h1>
                  <p>Профиль атлета</p>
                </>
              ) : error ? (
                <h1>Профиль недоступен</h1>
              ) : (
                <p role="status">Загружаем профиль…</p>
              )}
            </div>
          </div>
          <div className="ath-guest-cta">
            <p>
              {error ||
                (card?.canRequest
                  ? "Войди или зарегистрируйся, чтобы отправить заявку в друзья."
                  : card
                    ? "Новые заявки отключены. Уже в друзьях? Войди в аккаунт."
                    : "")}
            </p>
            <button type="button" className="button primary" onClick={onLogin}>
              {card?.canRequest ? (
                <>
                  <UserPlus size={18} /> Добавить в друзья
                </>
              ) : (
                <>
                  Войти в Тягу <ArrowRight size={18} />
                </>
              )}
            </button>
            {card?.canRequest && (
              <button type="button" className="text-button" onClick={onLogin}>
                Войти в аккаунт
              </button>
            )}
          </div>
        </div>
      </m.section>
    </main>
  );
}
