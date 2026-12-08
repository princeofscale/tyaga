import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 640px)";
const media = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;

function subscribe(onChange: () => void) {
  const query = media();
  if (!query) return () => {};
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

/** A narrow live Gym screen benefits from the phone layout, even with a keyboard attached. */
export const useWorkoutPhone = () => useSyncExternalStore(subscribe, () => media()?.matches ?? false, () => false);
