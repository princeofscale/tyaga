import { RoomLink } from "../domain/LiveSession";

let pending: string | null = null;

/**
 * Ссылка в комнату (`?r=КОД`) читается один раз при загрузке: человек мог прийти по ней ещё
 * разлогиненным, а после входа в аккаунт приложение открывается заново. Код убираем из адреса сразу,
 * чтобы перезагрузка страницы не предлагала войти снова. Адрес трогаем, только если ссылку поняли;
 * приглашение дружить (`?friend=`) живёт отдельно и здесь не затрагивается.
 */
function capture() {
  if (typeof window === "undefined") return;
  const { search, pathname, hash } = window.location;
  const code = RoomLink.parse(search);
  if (!code) return;
  pending = code;
  window.history.replaceState(window.history.state, "", pathname + RoomLink.strip(search) + hash);
}
capture();

/** Read without consuming: React may restart a render before mounting the journal. */
export function pendingRoomInvite(): string | null {
  return pending;
}

/** Consume from the handoff only after the journal has committed the invite to state. */
export function acknowledgeRoomInvite(code: string): void {
  if (pending === code) pending = null;
}
