/// <reference types="office-js" />
import { studioChannel } from "./nativeStudioChannel";
import { registerCommands } from "./commands";
import { configurePaneHost } from "../host/paneHost";
import { MacHostAdapter } from "./MacHostAdapter";
import { CompanionHost } from "./companionHost";

const status = document.getElementById("root")!;
async function start() {
  document.documentElement.dataset.platform = "mac";
  if (location.pathname.endsWith("/companion.html")) {
    const client = location.hash.slice(1);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(client)) {
      throw new Error("请在 PowerPoint 的 LiquidSlide 选项卡中打开浮动面板。");
    }
    // Loading the same URL with a new fragment is a same-document navigation
    // in WebKit. Rebuild the adapter so pending work cannot target the old deck.
    window.addEventListener("hashchange", () => location.reload());
    const host = new CompanionHost(client);
    configurePaneHost(() => host);
    if (studioChannel()) {
      const [{ startNativeStudio }] = await Promise.all([import("./nativeStudio"), host.connect()]);
      startNativeStudio(status);
    } else {
      await host.connect();
      await import("../index");
    }
    return;
  }
  if (typeof Office === "undefined") throw new Error("无法载入 Microsoft Office.js。请检查网络后重新打开面板。");
  if (location.pathname.endsWith("/mac-dialog.html")) {
    await Office.onReady();
    const { renderDialog } = await import("./toolsDialog");
    await renderDialog();
    return;
  }
  const host = new MacHostAdapter();
  registerCommands(host);
  const info = await Office.onReady();
  if (info.host !== Office.HostType.PowerPoint || !Office.context.requirements.isSetSupported("PowerPointApi", "1.8")) {
    throw new Error("请在支持 PowerPointApi 1.8 的 Mac 版 PowerPoint 中打开 LiquidSlide。");
  }
  // Older presentations can request a visible task pane when loading the runtime.
  const hidePane = () => Office.addin?.hide?.().catch(() => {});
  void Office.addin?.onVisibilityModeChanged?.(({ visibilityMode }) => {
    if (visibilityMode === Office.VisibilityMode.taskpane) void hidePane();
  }).catch(() => {});
  await hidePane();
}
void start().catch(error => {
  if (location.pathname.endsWith("/companion.html") && studioChannel()) {
    studioChannel()?.postMessage({ type: "error", message: String(error.message ?? error) });
    return;
  }
  status.classList.add("connecting");
  status.setAttribute("role", "alert");
  status.textContent = String(error.message ?? error);
  if (location.pathname.endsWith("/companion.html")) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "重新连接";
    retry.onclick = () => location.reload();
    status.append(retry);
  }
});
