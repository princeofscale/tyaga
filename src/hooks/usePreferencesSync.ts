import { useEffect, useRef } from "react";
import { UserPreferences, type UserPreferencesPayload } from "../domain/UserPreferences";
import { PreferencesSync } from "../services/PreferencesSync";

const PREFERENCE_EVENTS = [
  "tyaga:preferences-change",
  "tyaga:gym-inventory-change",
  "tyaga:exercise-notes-change",
  "tyaga:biomechanics-profile-change",
  "tyaga:supplements-change",
  "tyaga:avoid-exercises-change",
  "tyaga:joint-pain-change",
  "tyaga:deload-change",
  "tyaga:body-measurements-change",
] as const;

/**
 * Keeps account-scoped UserPreferences synchronized between local storage stores and D1 `/api/preferences`.
 * Protects offline edits via PreferencesSync and notifies App state whenever remote/local preferences change.
 */
export function usePreferencesSync(
  accountId: string,
  onSynced: (prefs: UserPreferencesPayload) => void,
): void {
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const lastJsonRef = useRef("");
  const pullingRef = useRef(false);

  useEffect(() => {
    let active = true;
    const syncer = new PreferencesSync(accountId);

    const pullPrefs = async () => {
      pullingRef.current = true;
      try {
        await syncer.pull();
        if (!active) return;
        const current = UserPreferences.readLocal(accountId);
        lastJsonRef.current = JSON.stringify(current);
        onSyncedRef.current(current);
      } finally {
        pullingRef.current = false;
      }
    };
    void pullPrefs();

    const onLocalPrefChange = () => {
      if (pullingRef.current) return;
      const current = UserPreferences.readLocal(accountId);
      const serialized = JSON.stringify(current);
      if (serialized === lastJsonRef.current) return;
      lastJsonRef.current = serialized;
      onSyncedRef.current(current);
      void syncer.push(current);
    };

    for (const ev of PREFERENCE_EVENTS) window.addEventListener(ev, onLocalPrefChange);
    const onCloudDone = () => void pullPrefs();
    window.addEventListener("tyaga:cloud-sync-complete", onCloudDone);
    return () => {
      active = false;
      for (const ev of PREFERENCE_EVENTS) window.removeEventListener(ev, onLocalPrefChange);
      window.removeEventListener("tyaga:cloud-sync-complete", onCloudDone);
    };
  }, [accountId]);
}
