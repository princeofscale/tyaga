import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BodyweightJournal } from "../services/BodyweightJournal";
import { weightClient } from "../services/BodyweightApi";
import { cloudState, weightCacheBinding } from "../device/cloudSync";
import { BodyweightContext } from "./bodyweightStore";

/** One account-bound journal serves the profile, workout defaults, backup and weight screen. */
export function BodyweightProvider({
  accountId,
  timeZone,
  children,
}: {
  accountId: string;
  timeZone: string;
  children: ReactNode;
}) {
  const [cloud, setCloud] = useState(() =>
    import.meta.env.MODE === "device" ? cloudState() : null,
  );
  const binding = import.meta.env.MODE === "device" ? weightCacheBinding(accountId) : undefined;
  const cloudToken = cloud?.accountId === accountId ? cloud.token : undefined;
  const journal = useMemo(() => {
    // A cached email selects the same outbox in airplane mode, but never authorizes a request.
    const client = binding === undefined || cloudToken ? weightClient() : {
      async request(): Promise<never> { throw new Error("Журнал веса ждёт подключения к облаку"); },
    };
    return new BodyweightJournal(accountId, timeZone, client, binding);
  }, [accountId, timeZone, binding, cloudToken]);
  useEffect(() => {
    const changed = () =>
      setCloud(import.meta.env.MODE === "device" ? cloudState() : null);
    window.addEventListener("tyaga:cloud", changed);
    changed();
    return () => window.removeEventListener("tyaga:cloud", changed);
  }, []);
  useEffect(() => {
    const sync = () => {
      if (
        document.visibilityState === "visible" &&
        (import.meta.env.MODE !== "device" || cloudState()?.accountId === accountId)
      )
        void journal.sync();
    };
    // Только запись самого журнала. Отправка — только если в нём есть неотправленное: иначе две вкладки, обновляя
    // «последняя синхронизация», бесконечно перебрасывают друг другу один и тот же ключ.
    const storage = (e: StorageEvent) => {
      if (!journal.watches(e.key)) return;
      journal.reload();
      if (journal.pendingCount > 0) sync();
    };
    window.addEventListener("storage", storage);
    window.addEventListener("online", sync);
    window.addEventListener("tyaga:synced", sync);
    document.addEventListener("visibilitychange", sync);
    const timer = window.setInterval(sync, 30000);
    sync();
    return () => {
      clearInterval(timer);
      window.removeEventListener("storage", storage);
      window.removeEventListener("online", sync);
      window.removeEventListener("tyaga:synced", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [accountId, journal]);
  return <BodyweightContext.Provider value={journal}>{children}</BodyweightContext.Provider>;
}
