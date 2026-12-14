import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock3,
  Dumbbell,
  Flame,
  Link2,
  LockKeyhole,
  Pencil,
  Trophy,
  Users,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { FriendsService, type FriendAthleteWorkouts, type FriendWorkout } from "../../domain/FriendsService";
import { StrengthTotal } from "../../domain/StrengthTotal";
import { TrainingVolume } from "../../domain/TrainingVolume";
import { VolumeLabel } from "../../domain/VolumeLabel";
import type { AccountProfile } from "../../lib/account";
import { addCalendarDays, calendarWeek } from "../../lib/calendar";
import { fmt, type Workout } from "../../lib/model";
import { quantity } from "../../lib/quantity";
import { useNow } from "../../lib/useNow";
import { friendsApi } from "../../services/FriendsApi";
import { profilePath } from "../navigation/profileRoute";
import plate from "../../assets/tyaga-plate.webp";
import { ProfileRhythm } from "./ProfileRhythm.tsx";
import { profileWeekLabel, type ProfileWeek } from "./profileRhythm";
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
        <span aria-live="polite">{status === "copied" ? "Скопировано" : "Ссылка"}</span>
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
  const [given, setGiven] = useState(workout.hasGivenKudos);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const count = Math.max(0, workout.kudosCount + Number(given) - Number(workout.hasGivenKudos));
  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      await friendsApi.request(`/api/friends/kudos/${encodeURIComponent(workout.id)}`, "PUT", {
        given: !given,
      });
      setGiven(!given);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ath-respect">
      <button type="button" aria-pressed={given} disabled={busy} onClick={() => void toggle()}>
        <Flame size={16} />
        Респект{count > 0 && ` · ${count}`}
      </button>
      {failed && <small role="alert">Не удалось отправить. Попробуй ещё раз.</small>}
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
  const [limit, setLimit] = useState(8);
  const [feedWeek, setFeedWeek] = useState<ProfileWeek>();
  const feedHeading = useRef<HTMLHeadingElement>(null);
  const [peer, setPeer] = useState<FriendAthleteWorkouts & { receivedAt: number }>();
  const clock = useNow(!!peer && FriendsService.isOnline(peer.athlete, peer.serverTime), 5000);
  const [error, setError] = useState(false);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (own) return;
    const controller = new AbortController();
    const { signal } = controller;
    friendsApi
      .request<FriendAthleteWorkouts>(
        `/api/friends/athletes/${encodeURIComponent(athleteId)}/workouts`,
        "GET",
        undefined,
        signal,
      )
      .then((data) => {
        if (!signal.aborted) setPeer({ ...data, receivedAt: Date.now() });
      })
      .catch(() => {
        if (!signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [athleteId, own, request]);
  const local = useMemo(() => {
    if (!own) return null;
    const volume = TrainingVolume.sessions(workouts, { now, timeZone });
    const sessions = Array.from(volume.sessions.values(), ({ workout }) => workout).sort(
      (a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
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
  const sessionDates = useMemo(() => local?.sessions.map((w) => w.date) ?? [], [local]);
  const activity = useMemo(() => {
    if (own) return [];
    const start = addCalendarDays(calendarWeek(today).from, -7 * 11);
    const trained = new Set(source?.map((w) => w.date));
    return Array.from({ length: 84 }, (_, i) => {
      const date = addCalendarDays(start, i);
      return { date, done: trained.has(date) };
    });
  }, [own, today, source]);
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
            <p>Проверь подключение. Ритм и рекорды видны только тебе.</p>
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
  const name = own ? account.displayName : peer!.athlete.displayName;
  const focus = peer && FriendsService.isOnline(
    peer.athlete,
    peer.serverTime + Math.max(0, clock - peer.receivedAt),
  ) ? peer.athlete.focus : "";
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join("")
    .toUpperCase();
  const volume = local?.total ?? peer!.workouts.reduce((n, w) => n + w.volumeKg, 0);
  const sets = local?.sets ?? peer!.workouts.reduce((n, w) => n + w.setsCount, 0);
  const dates = activity.filter((d) => d.done).length;
  const feed = feedWeek ? source.filter((w) => w.date >= feedWeek.from && w.date <= feedWeek.through) : source;
  return (
    <m.div
      className={own ? "ath-page ath-own" : "ath-page"}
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
        {own ? (
          <div className="ath-own-cover">
            <img className="ath-plate" src={plate} alt="" />
            <div className="ath-own-person">
              <div className="ath-avatar" aria-hidden="true">{initials}</div>
              <div className="ath-name">
                <div className="ath-kicker">Мой профиль</div>
                <h1>{name}</h1>
              </div>
            </div>
            <div className="ath-own-meta">
              <div className="ath-actions">
                <button className="button primary" type="button" onClick={onEdit}>
                  <Pencil size={16} aria-hidden="true" /> Редактировать
                </button>
                <ShareProfile id={account.id} />
              </div>
              <span className="ath-private"><LockKeyhole size={14} aria-hidden="true" /> Ритм и рекорды видны только тебе</span>
            </div>
          </div>
        ) : (
          <>
            <div className="ath-banner">
              <img src={plate} alt="" />
              <span>Напарник</span>
            </div>
            <div className="ath-identity">
              <div className="ath-avatar" aria-hidden="true">
                {initials}
              </div>
              <div className="ath-name">
                <h1>{name}</h1>
                <p>
                  {[peer?.athlete.gym, focus].filter(Boolean).join(" · ") || "В друзьях"}
                </p>
              </div>
              <div className="ath-actions">
                <ShareProfile id={athleteId} />
              </div>
            </div>
            <p className="ath-scope">Статистика и активность — по последним 20 тренировкам</p>
          </>
        )}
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
      </section>
      {own && <ProfileRhythm today={today} sessionDates={sessionDates} onShowWeek={(week) => {
        setFeedWeek(week);
        setLimit(8);
        feedHeading.current?.focus();
      }} />}
      <div className="ath-grid">
        <section className="ath-panel ath-feed">
          <h2 ref={feedHeading} tabIndex={own ? -1 : undefined}>Лента тренировок</h2>
          {feedWeek && (
            <div className="ath-feed-filter">
              <span role="status">{profileWeekLabel(feedWeek)}</span>
              <button type="button" className="text-button" onClick={() => {
                setFeedWeek(undefined);
                setLimit(8);
                feedHeading.current?.focus({ preventScroll: true });
              }}>Все тренировки</button>
            </div>
          )}
          {!feed.length && <p>{feedWeek ? "На этой неделе нет записей." : "Здесь появятся завершённые тренировки."}</p>}
          {feed.slice(0, limit).map((w) => {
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
              <button type="button" className="ath-row" key={w.id} onClick={() => onWorkout(w)}>
                {content}
                <ChevronRight size={16} />
              </button>
            );
          })}
          {feed.length > limit && (
            <button type="button" className="button secondary" onClick={() => setLimit(limit + 8)}>
              Показать ещё
            </button>
          )}
        </section>
        <aside className="ath-aside">
          {!own && <section className="ath-panel">
            <h2>Активность</h2>
            <p>{quantity(dates, "день", "дня", "дней")} в зале · 12 недель</p>
            <div className="ath-activity" aria-label="Дни тренировок за 12 недель">
              {activity.map(({ date, done }) => (
                <span
                  key={date}
                  title={dateText(date)}
                  className={done ? "done" : date > today ? "future" : ""}
                />
              ))}
            </div>
          </section>}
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
    </m.div>
  );
}
