import { useEffect, useRef, useState } from "react";
import { dismissTopLayer } from "../device/back";
import { profileId } from "../features/navigation/profileRoute";
import type { Draft } from "../lib/draft";
import type { ProductView } from "../features/navigation/AppChrome";
import type { ProgressTab } from "../features/progress/ProgressScreen";

type UseHistoryNavigationOptions = {
  layered: boolean;
  onPopProfile: (id: string | null, previous: ProductView) => void;
  profile: boolean;
  draft: Draft | null;
  onStartEmpty: () => void;
  onSetView: (view: ProductView) => void;
  onSetProgressTab: (tab: ProgressTab) => void;
  onCloseTopLayer: () => void;
};

/**
 * Coordinates browser back-button modal/view unwinding and PWA manifest query-param shortcuts.
 */
export function useHistoryNavigation({
  layered,
  onPopProfile,
  profile,
  draft,
  onStartEmpty,
  onSetView,
  onSetProgressTab,
  onCloseTopLayer,
}: UseHistoryNavigationOptions): void {
  const backEntry = useRef(false);
  const ignoringPop = useRef(false);
  const [backPops, setBackPops] = useState(0);

  // WebView can retain the history marker on reload, but not the open menu
  // or editor it represented. At the root the next Back belongs to Android.
  useEffect(() => {
    if (import.meta.env.MODE === "device" && history.state?.tyagaBack && !backEntry.current && !profileId(location.pathname)) {
      history.replaceState(null, "");
    }
  }, []);
  const wasProfile = useRef(profile);
  useEffect(() => {
    // Profile entries are real URLs. Keep their detail sheets on a separate back step.
    if (wasProfile.current !== profile) {
      wasProfile.current = profile;
      backEntry.current = Boolean(history.state?.tyagaBack);
    }
    if (layered && !backEntry.current) {
      history.pushState({ tyagaBack: true }, "");
      backEntry.current = true;
    } else if (!layered && backEntry.current) {
      backEntry.current = false;
      ignoringPop.current = true;
      history.back();
    }
  }, [layered, backPops, profile]);

  const profileRef = useRef(onPopProfile);
  profileRef.current = onPopProfile;
  const closeTopRef = useRef(onCloseTopLayer);
  closeTopRef.current = onCloseTopLayer;

  useEffect(() => {
    const onPop = () => {
      if (ignoringPop.current) {
        ignoringPop.current = false;
        return;
      }
      if (import.meta.env.MODE === "device" && backEntry.current && dismissTopLayer()) {
        backEntry.current = false;
        setBackPops((n) => n + 1);
        return;
      }
      const id = profileId(location.pathname);
      if (id || history.state?.returnFromProfile) {
        if (id && wasProfile.current && backEntry.current && !history.state?.tyagaBack) {
          backEntry.current = false;
          // Nested confirmations (especially the one-time recovery code) have their
          // own cancel guard. Back must behave like Escape, not unmount the editor.
          const nested = document.querySelectorAll<HTMLDialogElement>("dialog[open] dialog[open]");
          const top = nested.item(nested.length - 1);
          if (top) top.dispatchEvent(new Event("cancel", { cancelable: true }));
          else closeTopRef.current();
        } else {
          backEntry.current = Boolean(history.state?.tyagaBack);
          profileRef.current(id, history.state?.returnFromProfile ?? "overview");
        }
      } else {
        backEntry.current = false;
        closeTopRef.current();
      }
      setBackPops((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const startRef = useRef(onStartEmpty);
  startRef.current = onStartEmpty;
  const setViewRef = useRef(onSetView);
  setViewRef.current = onSetView;
  const setProgressTabRef = useRef(onSetProgressTab);
  setProgressTabRef.current = onSetProgressTab;
  const shortcutHandledRef = useRef(false);

  useEffect(() => {
    if (shortcutHandledRef.current || typeof window === "undefined") return;
    shortcutHandledRef.current = true;
    const url = new URL(window.location.href);
    const tab = url.searchParams.get("tab");
    const action = url.searchParams.get("action");
    if ((!tab && !action) || profileId(url.pathname)) return;
    if (tab === "progress") {
      setViewRef.current("progress");
      setProgressTabRef.current("analytics");
    } else if (tab === "bodyweight") {
      setViewRef.current("progress");
      setProgressTabRef.current("bodyweight");
    } else if (action === "start") {
      if (draft) {
        setViewRef.current("workout");
      } else {
        startRef.current();
      }
    }
    url.searchParams.delete("tab");
    url.searchParams.delete("action");
    window.history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  }, [draft]);
}
