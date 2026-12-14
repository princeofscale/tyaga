import { useState } from "react";
import { Check, UserPlus, UserMinus, X } from "lucide-react";
import type { FriendAthleteWorkouts } from "../../domain/FriendsService";
import { friendsApi } from "../../services/FriendsApi";
import Modal from "../../components/Modal";

export default function ConnectionActions({
  peer,
  onChange,
}: {
  peer: FriendAthleteWorkouts;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const status = peer.relationship ?? "friends";
  async function act(method: "PUT" | "DELETE" | "POST") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const id = peer.athlete.id;
      if (method === "POST")
        await friendsApi.request("/api/friends/requests", method, {
          profileId: id,
        });
      else
        await friendsApi.request(
          `/api/friends/connections/${encodeURIComponent(id)}`,
          method,
          {},
        );
      onChange();
    } catch (e) {
      setConfirm(false);
      setBusy(false);
      setError(e instanceof Error ? e.message : "Не удалось обновить заявку.");
    }
  }
  return (
    <>
      {status === "none" && peer.canRequest && (
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => void act("POST")}
        >
          <UserPlus size={17} />
          Добавить в друзья
        </button>
      )}
      {status === "incoming" && (
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => void act("PUT")}
        >
          <Check size={17} />
          Принять заявку
        </button>
      )}
      {(status === "incoming" || status === "outgoing") && (
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void act("DELETE")}
        >
          <X size={17} />
          {status === "incoming" ? "Отклонить" : "Отменить заявку"}
        </button>
      )}
      {status === "friends" && (
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          <UserMinus size={17} />
          Удалить из друзей
        </button>
      )}
      {error && <span role="alert">{error}</span>}
      {confirm && (
        <Modal
          title="Удалить из друзей?"
          onClose={() => (busy ? false : setConfirm(false))}
        >
          <p className="ath-confirm">
            Вы с {peer.athlete.displayName} больше не увидите тренировки друг
            друга. Взаимные респекты и доступ к общим программам будут удалены.
          </p>
          <div className="ath-actions">
            <button
              type="button"
              className="button secondary"
              data-autofocus
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void act("DELETE")}
            >
              Удалить
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
