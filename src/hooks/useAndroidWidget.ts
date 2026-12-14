import { Capacitor, registerPlugin } from "@capacitor/core";
import { useEffect, useRef } from "react";
import {
  listenForWidgetLaunch, widgetSnapshot,
  type WidgetActions, type WidgetBridge, type WidgetInput,
} from "../device/androidWidget";

const android = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("AndroidWidget")
  ? registerPlugin<WidgetBridge>("AndroidWidget") : null;

function editing() {
  return !!document.querySelector('dialog[open], [role="alertdialog"], [role="menu"], [aria-modal="true"]') ||
    !!document.activeElement?.matches('input:not([type="button"]), textarea, select, [contenteditable="true"]');
}

// A real unmount (logout) clears the widget. Ignore React StrictMode effect replay
// and replacements in the same commit; the new owner publishes its own scope.
let mounted = 0;

export function useAndroidWidget(input: WidgetInput & WidgetActions) {
  const latest = useRef(input);
  latest.current = input;
  const { accountId, ready } = input;
  // Depend on only the disclosed fields, not every edit to the draft or foreground clock.
  const snapshot = android && JSON.stringify(widgetSnapshot(input));
  useEffect(() => {
    if (!android || !snapshot) return;
    void android.sync(JSON.parse(snapshot)).catch(() => {});
  }, [snapshot]);

  useEffect(() => {
    if (!android) return;
    const generation = ++mounted;
    return () => queueMicrotask(() => {
      if (mounted === generation) void android.sync({ accountId: "", ready: false }).catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (!android || !ready || !accountId) return;
    return listenForWidgetLaunch(android, () => {
      const current = latest.current;
      if (!current.ready || current.accountId !== accountId) return null;
      return current.blocked || editing() ? { ...current, blocked: true } : current;
    });
  }, [accountId, ready]);
}
