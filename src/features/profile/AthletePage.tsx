import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Dumbbell,
  Flame,
  Link2,
  Pencil,
  ShieldCheck,
  LockKeyhole,
  Trophy,
  Users,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import type {
  ProfilePrivacy,
  FriendAthleteWorkouts,
  FriendWorkout,
} from "../../domain/FriendsService";
import { StrengthTotal } from "../../domain/StrengthTotal";
import { TrainingVolume } from "../../domain/TrainingVolume";
import { VolumeLabel } from "../../domain/VolumeLabel";
import type { AccountProfile } from "../../lib/account";
import { addCalendarDays, calendarWeek } from "../../lib/calendar";
import { fmt, type Workout } from "../../lib/model";
import { quantity } from "../../lib/quantity";
import { friendsApi } from "../../services/FriendsApi";
import { profilePath } from "../navigation/profileRoute";
import plate from "../../assets/tyaga-plate.webp";
import PrivacySettings from "./PrivacySettings";
import ConnectionActions from "./ConnectionActions";
import { useProfileRefresh } from "./useProfileRefresh";
import { useNow } from "../../lib/useNow";
import "./athlete.css";

interface Props {
  athleteId: string;
  account: AccountProfile;
  workouts: Workout[];
  today: string;
  timeZone: string;
  now: Date;
  onEdit: () => void;
  onBack: () => void;
  onFriends: () => void;
  onWorkout: (workout: Workout) => void;
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});
function dateText(date: string) {
  return dateFormat.format(new Date(date + "T12:00:00Z"));
}

function ShareProfile({ id }: { id: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const url = new URL(profilePath(id), location.href).href;
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("idle"), 3000);
    return () => clearTimeout(timer);
  }, [status]);
  if (import.meta.env.MODE === "device") return null;
  return (
    <>
      <button
        className="button secondary"
        type="button"
        title="Скопировать ссылку для друзей"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setStatus("copied");
          } catch {
            setStatus("manual");
          }
        }}
      >
        {status === "copied" ? <Check size={17} /> : <Link2 size={17} />}
        <span aria-live="polite">
          {status === "copied" ? "Скопировано" : "Ссылка"}
        </span>
      </button>
      {status === "manual" && (
        <input
          readOnly
          aria-label="Ссылка для друзей"
          onFocus={(e) => e.currentTarget.select()}
          value={url}
        />
      )}
    </>
  );
}

function Respect({ workout }: { workout: FriendWorkout }) {
  const [override, setOverride] = useState<{
    workout: FriendWorkout;
    given: boolean;
  }>();
  const given =
    override?.workout === workout ? override.given : workout.hasGivenKudos;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const count = Math.max(
    0,
    workout.kudosCount + Number(given) - Number(workout.hasGivenKudos),
  );
  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      await friendsApi.request(
        `/api/friends/kudos/${encodeURIComponent(workout.id)}`,
        "PUT",
        {
          given: !given,
        },
      );
      setOverride({ workout, given: !given });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ath-respect">
      <button
        type="button"
        aria-pressed={given}
        disabled={busy}
        onClick={() => void toggle()}
      >
        <Flame size={16} />
        Респект{count > 0 && ` · ${count}`}
      </button>
      {failed && (
        <small role="alert">Не удалось отправить. Попробуй ещё раз.</small>
      )}
    </div>
  );
}

export default function AthletePage({
  athleteId,
  account,
  workouts,
  now,
  today,
  timeZone,
  onEdit,
  onBack,
  onFriends,
  onWorkout,
}: Props) {
  const own = athleteId === "me" || athleteId === account.id;
  const reduced = useReducedMotion();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [privacy, setPrivacy] = useState<ProfilePrivacy>();
  const [saved, setSaved] = useState(false);
  const [received, setReceived] = useState(0);
  const [limit, setLimit] = useState(8);
  const [peer, setPeer] = useState<FriendAthleteWorkouts>();
  const [error, setError] = useState(false);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (!own || privacyOpen || saved) return;
    const controller = new AbortController();
    const { signal } = controller;
    friendsApi
      .request<ProfilePrivacy>("/api/friends/privacy", "GET", undefined, signal)
      .then((data) => {
        if (!signal.aborted) setPrivacy(data);
      })
      .catch(() => {
        if (!signal.aborted) setPrivacy(undefined);
      });
    return () => controller.abort();
  }, [own, privacyOpen, saved]);
  useProfileRefresh(
    own ? null : athleteId,
    async (signal) => {
      try {
        const data = await friendsApi.request<FriendAthleteWorkouts>(
          `/api/friends/athletes/${encodeURIComponent(athleteId)}/workouts?profile=1`,
          "GET",
          undefined,
          signal,
        );
        if (signal.aborted) return;
        setError(false);
        setReceived(Date.now());
        setPeer(data);
      } catch {
        if (signal.aborted) return;
        setPeer(undefined);
        setError(true);
      }
    },
    request,
  );
  const clock = useNow(!!peer?.athlete.activeUntil, 5000);
  const online =
    peer &&
    peer.athlete.activeUntil > peer.serverTime + Math.max(0, clock - received);
  const relationship = peer?.relationship ?? "friends";
  const hasHistory =
    own || (relationship === "friends" && !peer?.athlete.historyHidden);
  const local = useMemo(() => {
    if (!own) return null;
    const volume = TrainingVolume.sessions(workouts, { now, timeZone });
    const sessions = Array.from(
      volume.sessions.values(),
      ({ workout }) => workout,
    ).sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
    );
    return {
      sessions,
      byId: volume.sessions,
      total: volume.total,
      sets: volume.count,
      strength: StrengthTotal.fromWorkouts(sessions, timeZone, null, now),
    };
  }, [own, workouts, timeZone, now]);
  const source = local?.sessions ?? peer?.workouts;
  const activity = useMemo(() => {
    const start = addCalendarDays(calendarWeek(today).from, -7 * 11);
    const trained = new Set(source?.map((w) => w.date));
    return Array.from({ length: 84 }, (_, i) => {
      const date = addCalendarDays(start, i);
      return { date, done: trained.has(date) };
    });
  }, [today, source]);
  const back = (
    <button type="button" className="ath-back" onClick={onBack}>
      <ArrowLeft size={17} />
      Назад
    </button>
  );
  if (!source)
    return (
      <section className="ath-page">
        {back}
        {error ? (
          <div className="ath-panel" role="alert">
            <h1>Профиль недоступен</h1>
            <p>Возможно, профиль закрыт, ссылка устарела или нет связи.</p>
            <button
              className="button secondary"
              onClick={() => {
                setError(false);
                setRequest(request + 1);
              }}
            >
              Повторить
            </button>
          </div>
        ) : (
          <p role="status">Загружаем профиль…</p>
        )}
      </section>
    );
  const subtitle =
    relationship === "friends"
      ? online
        ? ["В зале", peer?.athlete.focus, peer?.athlete.gym]
            .filter(Boolean)
            .join(" · ")
        : "В друзьях"
      : relationship === "incoming"
        ? "Хочет добавить тебя в друзья"
        : relationship === "outgoing"
          ? "Заявка отправлена"
          : peer?.canRequest
            ? "Профиль атлета"
            : "Заявки отключены";
  const name = own ? account.displayName : peer!.athlete.displayName;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join("")
    .toUpperCase();
  const volume =
    local?.total ?? peer!.workouts.reduce((n, w) => n + w.volumeKg, 0);
  const sets =
    local?.sets ?? peer!.workouts.reduce((n, w) => n + w.setsCount, 0);
  const dates = activity.filter((d) => d.done).length;
  return (
    <m.div
      className="ath-page"
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <header className="ath-toolbar">
        {back}
        <button type="button" onClick={onFriends}>
          <Users size={17} />
          Друзья
          <ArrowUpRight size={15} />
        </button>
      </header>
      <section className="ath-cover">
        <div className="ath-banner">
          <img src={plate} alt="" />
          <span>
            {own
              ? "Мой профиль"
              : relationship === "friends"
                ? "Напарник"
                : "Атлет"}
          </span>
        </div>
        <div className="ath-identity">
          <div className="ath-avatar" aria-hidden="true">
            {initials}
          </div>
          <div className="ath-name">
            <h1>{name}</h1>
            <p>{own ? "Личный журнал" : subtitle}</p>
          </div>
          <div className="ath-actions">
            {own && (
              <button className="button primary" type="button" onClick={onEdit}>
                <Pencil size={16} />
                Редактировать
              </button>
            )}
            {peer && (
              <ConnectionActions
                key={relationship}
                peer={peer}
                onChange={() => {
                  setPeer(undefined);
                  setError(false);
                  setRequest((r) => r + 1);
                }}
              />
            )}
            {(own ? privacy?.publicLink : peer?.publicLink !== false) && (
              <ShareProfile id={own ? account.id : athleteId} />
            )}
          </div>
        </div>
        {own && (
          <div className="ath-privacy-row">
            <button
              type="button"
              onClick={() => {
                setSaved(false);
                setPrivacyOpen(true);
              }}
            >
              <ShieldCheck size={18} />
              Конфиденциальность
              <ChevronRight size={16} />
            </button>
            {privacy && (
              <small role="status">
                {saved && "Сохранено · "}
                {privacy.publicLink ? "Ссылка открыта" : "Ссылка закрыта"}
              </small>
            )}
          </div>
        )}
        {!hasHistory && (
          <p className="ath-private">
            <LockKeyhole size={17} />
            {relationship === "friends"
              ? "Журнал скрыт настройками атлета"
              : "Доступ к тренировкам можно получить только после подтверждения дружбы."}
          </p>
        )}
        {hasHistory && !own && (
          <p className="ath-scope">
            Статистика и активность — по последним 20 тренировкам
          </p>
        )}
        {hasHistory && (
          <dl className="ath-stats">
            <div>
              <dt>{own ? "Тренировки" : "В ленте"}</dt>
              <dd>{source.length}</dd>
            </div>
            <div>
              <dt>Тоннаж</dt>
              <dd>{VolumeLabel.short(volume)}</dd>
            </div>
            <div>
              <dt>Подходы</dt>
              <dd>{sets}</dd>
            </div>
          </dl>
        )}
      </section>
      {own && privacyOpen && (
        <PrivacySettings
          onClose={() => setPrivacyOpen(false)}
          onSaved={(p) => {
            setPrivacy(p);
            setSaved(true);
            setPrivacyOpen(false);
          }}
        />
      )}
      {hasHistory && (
        <div className="ath-grid">
          <section className="ath-panel ath-feed">
            <h2>Лента тренировок</h2>
            {!source.length && <p>Здесь появятся завершённые тренировки.</p>}
            {source.slice(0, limit).map((w) => {
              const shared = "setsCount" in w;
              const { count, kg } = shared
                ? { count: w.setsCount, kg: w.volumeKg }
                : local!.byId.get(w.id)!;
              const content = (
                <>
                  <span className="ath-glyph">
                    <Dumbbell size={21} />
                  </span>
                  <span className="ath-entry">
                    <time dateTime={w.date}>{dateText(w.date)}</time>
                    <strong>{w.name || "Тренировка"}</strong>
                    <small>
                      {quantity(count, "подход", "подхода", "подходов")}{" "}
                      {w.duration > 0 && (
                        <>
                          <Clock3 size={13} />
                          {w.duration} мин
                        </>
                      )}
                    </small>
                  </span>
                  <b>{VolumeLabel.short(kg)}</b>
                </>
              );
              return shared ? (
                <article key={w.id}>
                  <div className="ath-row">{content}</div>
                  <Respect workout={w} />
                </article>
              ) : (
                <button
                  type="button"
                  className="ath-row"
                  key={w.id}
                  onClick={() => onWorkout(w)}
                >
                  {content}
                  <ChevronRight size={16} />
                </button>
              );
            })}
            {source.length > limit && (
              <button
                type="button"
                className="button secondary"
                onClick={() => setLimit(limit + 8)}
              >
                Показать ещё
              </button>
            )}
          </section>
          <aside className="ath-aside">
            <section className="ath-panel">
              <h2>Активность</h2>
              <p>{quantity(dates, "день", "дня", "дней")} в зале · 12 недель</p>
              <div
                className="ath-activity"
                aria-label="Дни тренировок за 12 недель"
              >
                {activity.map(({ date, done }) => (
                  <span
                    key={date}
                    title={dateText(date)}
                    className={done ? "done" : date > today ? "future" : ""}
                  />
                ))}
              </div>
            </section>
            {local && (
              <section className="ath-panel">
                <h2>
                  <Trophy size={20} />
                  Личные рекорды
                </h2>
                <p>Расчётный максимум на 1 повтор</p>
                {Object.values(local.strength.lifts).map((lift) => (
                  <div key={lift.id} className="ath-record">
                    <span>{lift.label}</span>
                    <b>{lift.e1rmKg ? `${fmt(lift.e1rmKg)} кг` : "—"}</b>
                  </div>
                ))}
              </section>
            )}
          </aside>
        </div>
      )}
    </m.div>
  );
}
