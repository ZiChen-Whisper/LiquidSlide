import type { UserPreset } from "../domain/userPresets";
export async function openMacDialog(page: "about" | "pins" | "error", message = ""): Promise<string | undefined> {
  const url = new URL("mac-dialog.html", location.href);
  url.searchParams.set("page", page);
  if (message) url.hash = encodeURIComponent(message);
  return new Promise((resolve, reject) => {
    Office.context.ui.displayDialogAsync(url.href, { width: page === "about" ? 46 : 32, height: page === "about" ? 72 : 42 }, result => {
      if (result.status !== Office.AsyncResultStatus.Succeeded) { reject(new Error(result.error.message)); return; }
      const dialog = result.value;
      dialog.addEventHandler(Office.EventType.DialogMessageReceived, event => {
        if (!("message" in event) || (event.origin && event.origin !== location.origin)) return;
        dialog.close(); resolve(event.message || undefined);
      });
      dialog.addEventHandler(Office.EventType.DialogEventReceived, () => resolve(undefined));
    });
  });
}
export function pinned(pins: UserPreset[], id: string) {
  const item = pins.find(p => p.id === id);
  if (!item) throw new Error("此预设已取消固定或删除，请从快捷预设中重新选择。");
  return item;
}
