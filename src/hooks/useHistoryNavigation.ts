import { useEffect, useRef, useState } from "react";
import type { Draft } from "../lib/draft";
import type { ProductView } from "../features/navigation/AppChrome";
import type { ProgressTab } from "../features/progress/ProgressScreen";

type UseHistoryNavigationOptions = {
  layered: boolean;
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
  draft,
  onStartEmpty,
  onSetView,
  onSetProgressTab,
  onCloseTopLayer,
}: UseHistoryNavigationOptions): void {
  const backEntry = useRef(false);
  const ignoringPop = useRef(false);
  const [backPops, setBackPops] = useState(0);

  useEffect(() => {
    if (layered && !backEntry.current) {
      history.pushState({ tyagaBack: true }, "");
      backEntry.current = true;
    } else if (!layered && backEntry.current) {
      backEntry.current = false;
      ignoringPop.current = true;
      history.back();
    }
  }, [layered, backPops]);

  const closeTopRef = useRef(onCloseTopLayer);
  closeTopRef.current = onCloseTopLayer;

  useEffect(() => {
    const onPop = () => {
      if (ignoringPop.current) {
        ignoringPop.current = false;
        return;
      }
      backEntry.current = false;
      closeTopRef.current();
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
    if (!tab && !action) return;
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
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [draft]);
}
