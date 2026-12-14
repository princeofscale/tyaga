// Prefer the focused dialog: a nested confirmation can be rendered before
// its parent in the React tree. Cancel follows the component's own guard.
export function dismissTopLayer(): boolean {
  if ("hidePopover" in HTMLElement.prototype) {
    const popover = document.querySelector<HTMLElement>("[popover]:popover-open");
    if (popover) {
      popover.hidePopover();
      return true;
    }
  }
  const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
  const dialog = document.activeElement?.closest<HTMLDialogElement>("dialog[open]") ?? dialogs.item(dialogs.length - 1);
  const layer = dialog ?? document;
  const menu = layer.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"][aria-expanded="true"]');
  if (menu) {
    menu.click();
    menu.focus({ preventScroll: true });
    return true;
  }
  if (dialog) {
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    return true;
  }
  const input = document.activeElement;
  if (input instanceof HTMLInputElement && input.closest(".gym-set-fields")?.querySelector(".gym-key-strip")) {
    input.blur();
    return true;
  }
  const options = document.querySelector<HTMLDetailsElement>(".gym-quick-settings[open]");
  if (options) {
    options.open = false;
    return true;
  }
  const exercises = document.querySelector<HTMLButtonElement>('.gym-exercises-toggle[aria-expanded="true"]');
  if (exercises?.getClientRects().length) {
    exercises.click();
    return true;
  }
  return false;
}

/** Android dispatches Back *after* its IME has had first refusal. Never
 * navigate a WebView to an unrelated page (including on a cold launch). */
export function handleAndroidBack(event: Event) {
  if (dismissTopLayer()) event.preventDefault();
  else if (history.state?.tyagaBack || history.state?.profileEntry) {
    event.preventDefault();
    history.back();
  }
}
