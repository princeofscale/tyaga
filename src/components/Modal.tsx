import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Запас на случай, если animationend не придёт (вкладка в фоне, анимации отключены стилями). */
const EXIT_FALLBACK_MS = 260;

export default function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void | false; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const callback = useRef(onClose); callback.current = onClose;
  const [closing, setClosing] = useState(false);
  const finished = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // showModal() ставит фокус на первую кнопку («Закрыть окно»); элемент, помеченный data-autofocus, забирает его себе.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => { window.clearTimeout(timer.current); if (dialog.open) dialog.close(); };
  }, []);
  /** Родитель снимает окно с экрана только после анимации выхода: один раз, как бы ни закрыли (кроме ответа `false`). */
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    // A veto must also cancel this attempt's fallback, or it can close a now-idle dialog later.
    window.clearTimeout(timer.current);
    timer.current = undefined;
    // `false` — родитель оставил окно открытым (например, спросил про несохранённые правки или идёт запрос): им можно пользоваться дальше.
    if (callback.current() === false) {
      finished.current = false;
      setClosing(false);
      return;
    }
    // Страховка от soft-lock: если родитель по ошибке не размонтировал окно, закрываем нативный <dialog>.
    if (ref.current?.open) ref.current.close();
  }, []);
  const requestClose = useCallback(() => {
    if (finished.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
    setClosing(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(finish, EXIT_FALLBACK_MS);
  }, [finish]);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''} ${closing ? 'closing' : ''}`} aria-labelledby={titleId}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); requestClose(); }}
    onClick={e => { if (e.target === e.currentTarget) requestClose(); }}
    onAnimationEnd={e => { if (closing && timer.current !== undefined && e.target === e.currentTarget) finish(); }}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" onClick={requestClose} aria-label="Закрыть окно"><X size={20} /></button></div>
    {children}
  </dialog>;
}
