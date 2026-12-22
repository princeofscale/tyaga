import { useMemo } from "react";
import { SeriesGoals } from "../domain/SeriesGoals";
import { useStorageRevision } from "../lib/useNow";

export function useSeriesGoals(accountId?: string) {
  const rev = useStorageRevision(["tyaga:preferences-change", "storage"]);
  return useMemo(() => {
    void rev;
    return accountId ? SeriesGoals.read(accountId) ?? [] : [];
  }, [accountId, rev]);
}
