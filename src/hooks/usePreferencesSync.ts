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
  useEffect(() => {
    let active = true;
    let applyingRemote = false;
    let lastJson = JSON.stringify(UserPreferences.readLocal(accountId));
    let pulling = false;
    let pullAgain = false;
    const syncer = new PreferencesSync(accountId);

    const pullPrefs = async () => {
      if (pulling) {
        pullAgain = true;
        return;
      }
      pulling = true;
      try {
        do {
          pullAgain = false;
          await syncer.pull((apply) => {
            applyingRemote = true;
            try {
              apply();
            } finally {
              applyingRemote = false;
            }
          });
          if (!active) return;
          const current = UserPreferences.readLocal(accountId);
          lastJson = JSON.stringify(current);
          onSyncedRef.current(current);
        } while (pullAgain);
      } finally {
        pulling = false;
      }
    };

    const onLocalPrefChange = () => {
      if (applyingRemote) return;
      const current = UserPreferences.readLocal(accountId);
      const serialized = JSON.stringify(current);
      if (serialized === lastJson) return;
      lastJson = serialized;
      onSyncedRef.current(current);
      void syncer.push(current);
    };

    for (const ev of PREFERENCE_EVENTS) window.addEventListener(ev, onLocalPrefChange);
    const onCloudDone = () => void pullPrefs();
    window.addEventListener("tyaga:cloud-sync-complete", onCloudDone);
    void pullPrefs();
    return () => {
      active = false;
      for (const ev of PREFERENCE_EVENTS) window.removeEventListener(ev, onLocalPrefChange);
      window.removeEventListener("tyaga:cloud-sync-complete", onCloudDone);
    };
  }, [accountId]);
}
