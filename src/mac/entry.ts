/// <reference types="office-js" />
import { registerCommands } from "./commands";
import { configurePaneHost } from "../host/paneHost";
import { MacHostAdapter } from "./MacHostAdapter";
const status = document.getElementById("root")!;
async function start() {
  if (typeof Office === "undefined") throw new Error("无法载入 Microsoft Office.js。请检查网络后重新打开面板。");
  if (location.pathname.endsWith("/mac-dialog.html")) {
    await Office.onReady();
    const { renderDialog } = await import("./toolsDialog");
    await renderDialog();
    return;
  }
  const host = new MacHostAdapter();
  configurePaneHost(() => host);
  registerCommands(host);
  const info = await Office.onReady();
  if (info.host !== Office.HostType.PowerPoint || !Office.context.requirements.isSetSupported("PowerPointApi", "1.8")) {
    throw new Error("请在支持 PowerPointApi 1.8 的 Mac 版 PowerPoint 中打开 LiquidSlide。");
  }
  await import("../index");
  void Office.addin.onVisibilityModeChanged(({ visibilityMode }) => {
    if (visibilityMode === Office.VisibilityMode.taskpane) host.onShown?.(); else host.onHidden?.();
  });
}
void start().catch(error => { status.textContent = String(error.message ?? error); });
