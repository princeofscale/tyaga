import { useSyncExternalStore } from "react";

const KEY = "tyaga_power_saver";
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function read() {
  try { return import.meta.env.MODE === "device" && localStorage.getItem(KEY) === "1"; }
  catch { return false; }
}
let enabled = read();
const current = () => enabled;
export const usePowerSaver = () => useSyncExternalStore(subscribe, current, () => false);

export function setPowerSaver(value: boolean) {
  enabled = value;
  try { localStorage.setItem(KEY, value ? "1" : "0"); } catch { /* preference is still valid for this session */ }
  listeners.forEach((notify) => notify());
}
