import { useEffect, useState } from "react";
import { readRecovery, recoveryList, type RecoveryInfo } from "../device/recoveryStore";

/** An automatic copy goes through the same preview and validation as a picked file. */
export function RecoveryPicker({ owner, disabled, onSelect }: {
  owner: string; disabled: boolean; onSelect: (file: File) => void;
}) {
  const [rows, setRows] = useState<RecoveryInfo[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let live = true;
    function refresh() {
      void recoveryList(owner).then(list => { if (live) setRows(list); }, () => {
        if (live) setError("Не удалось прочитать автокопии. Можно выбрать файл выше.");
      });
    }
    refresh();
    window.addEventListener("tyaga:recovery", refresh);
    return () => { live = false; window.removeEventListener("tyaga:recovery", refresh); };
  }, [owner]);

  async function select(row: RecoveryInfo, part: number) {
    setLoading(true);
    setError("");
    try {
      const text = await readRecovery(owner, row.id, part);
      onSelect(new File([text], `Автокопия ${row.day} · ${part + 1}.json`, { type: "application/json" }));
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось прочитать автокопию."); }
    finally { setLoading(false); }
  }
  if (!rows.length && !error) return null;
  return (
    <section className="restore-plan" aria-label="Автокопии на телефоне">
      <h3>На этом телефоне</h3>
      {rows.map(row => Array.from({ length: row.parts }, (_, part) => (
        <button type="button" className="button secondary recovery-version" key={`${row.id}:${part}`}
          disabled={loading || disabled} onClick={() => void select(row, part)}>
          <b>{row.beforeRestore ? "Перед переносом · " : ""}
            {new Date(row.at).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b>
          <span>Тренировок: {row.count}{row.draft ? " · черновик" : ""}{row.parts > 1 ? ` · часть ${part + 1} из ${row.parts}` : ""}</span>
        </button>
      )))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
