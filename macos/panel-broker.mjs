// A workbench session belongs to the Office runtime that opened it. Requests are
// delivered once: a lost reply to a PowerPoint write must never repeat the write.
import { createWakeup } from "./wakeup.mjs";
import { createWindowLayout, readRibbonWindow, listDocumentWindows, selectDocumentWindow, legacyGlassWindow } from "./panel-window.mjs";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { setTimeout, clearTimeout } from "node:timers";
import { URL, fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const methods = new Set(["inspectSelection", "captureSelection", "sampleContour", "captureBackground", "applyFill", "applyShadow", "removeOutline",
  "getPreferences", "setPreferences", "showAbout", "presetSnapshot", "commitPresets", "panelState", "scanGlass", "chooseGlass", "finishGlass"]);
const appPath = fileURLToPath(new URL("./LiquidSlide.app", import.meta.url));

async function launch(client, existingLayout, destination, windowKey) {
  await access(appPath, constants.R_OK);
  const {stdout} = await run("/usr/bin/sw_vers", ["-productVersion"]);
  if (parseInt(stdout, 10) < 26) throw Error("原生工作台需要 macOS 26 或更高版本。");
  const layout = existingLayout ?? createWindowLayout();
  await Promise.all([
    destination && !windowKey ? undefined : layout.capture(windowKey),
    run("/usr/bin/open", [...(destination === "preferences" || destination === "about" ? [] : ["-g"]), "-a", appPath, "liquidslide://panel/" + client + (destination ? "?view=" + destination : "")], {timeout: 10000})
  ]);
  return layout;
}
export function createPanelBroker(openWindow = launch, timeout = 75000, now = Date.now, windowsAPI = {list:listDocumentWindows, select:selectDocumentWindow, legacy:legacyGlassWindow}) {
  let generation = 0;
  const work = createWakeup();
  let session, switchingFrom, opening = Promise.resolve();
  function detach() {
    if (!session) return;
    for (const request of [...session.pending.values()]) request.finish(Error("面板已切换到另一份演示文稿，请重新打开。"));
    session = undefined;
    work.notify();
  }
  function open(client, destination, ...binding) {
    generation++;
    const task = opening.then(async () => {
      if (session?.client === client) {
        session.lastUse = now();
        session.layout = await openWindow(client,session.layout,destination,...binding);
        return {};
      }
      const previous = session;
      switchingFrom = previous;
      session = {client, lastUse:now(), pending:new Map()};
      try { session.layout = await openWindow(client,undefined,destination,...binding); }
      catch (error) { detach(); session = previous; throw error; }
      finally { switchingFrom = undefined; work.notify(); }
      if (previous) {
        await previous.layout?.request("release");
        for (const request of [...previous.pending.values()]) request.finish(Error("面板已切换文稿。"));
      }
      return {};
    });
    opening = task.catch(() => {});
    return task;
  }
  return async function handle(op, body, signal) {
    const {client} = body ?? {};
    if (typeof client !== "string" || !uuid.test(client)) throw Error("无效的面板会话。");
    if (op === "open") {
      if (body.destination !== undefined && !["about","preferences","library"].includes(body.destination)) throw Error("未知的窗口。");
      if (body.windowKey !== undefined && (typeof body.windowKey !== "string" || !body.windowKey.includes("\u001e") || body.windowKey.length > 10000)) throw Error("无效的 PowerPoint 窗口。");
      return open(client, body.destination, ...(body.windowKey ? [body.windowKey] : []));
    }
    // LaunchServices opens the inspector in parallel with the PowerPoint query.
    // Only the key confirmed by capture belongs to this session.
    if (op === "status" || op === "documents") await opening;
    if (op === "recover") {
      // A fresh supervisor has no session. Only an already running inspector
      // can supply a previous saved path. Never resume a write or infer focus.
      const key = body.windowKey;
      if (generation || session || typeof key !== "string" || !key.startsWith("/") ||
          !key.includes("\u001e") || key.length > 10000) return {started:false};
      const rows = await windowsAPI.list();
      if (generation || session || signal?.aborted || rows.filter(row => row === key).length !== 1)
        return {started:false};
      const attempt = ++generation;
      const started = await windowsAPI.select(key, undefined, () => generation === attempt && !session && !signal?.aborted);
      return {started:started !== false};
    }
    if (op === "switch") {
      generation++;
      if (typeof body.windowKey !== "string") throw Error("请选择 PowerPoint 窗口。");
      await windowsAPI.select(body.windowKey);
      return {};
    }
    if (op === "window") {
      await opening;
      // WebKit suspends its editor polling when the panel is covered. The native
      // window still tracks its PowerPoint document, so keep that session usable.
      if (session?.client === client && body.action === "inspect" && session.layout) session.lastUse = now();
    }
    if (session && !session.pending.size && now() - session.lastUse > 120000) {
      const expired = session;
      detach();
      await expired.layout?.request("release");
    }
    if (op === "documents") {
      const windows = await windowsAPI.list();
      const key = session?.client === client ? session.layout?.key : null;
      const candidate = key && !windows.includes(key) ? session.layout.candidate : undefined;
      return {windows, current: windows.includes(key) ? key : null,
        ...(candidate && windows.includes(candidate) ? {candidate} : {})};
    }
    if (op === "status") {
      const bounds = session?.client === client && body.ribbonWindow === true ? await readRibbonWindow() : undefined;
      return {active:session?.client === client, windowKey:session?.client === client ? session.layout?.key : undefined, ...(bounds ? {bounds} : {})};
    }
    if (op === "next") {
      if (body.wait && session?.client === client && !session.pending.size && !switchingFrom) {
        await work.wait(work.revision, signal);
        if (signal?.aborted) return {};
      }
      if (switchingFrom?.client === client) return {};
      if (session?.client !== client) return {detached:true};
      for (const request of session.pending.values()) {
        if (request.delivered) return {};
        request.delivered = true;
        return {id:request.id, method:request.method, args:request.args};
      }
      return {};
    }
    if (session?.client !== client) throw Error("会话已结束，请在目标演示文稿中重新打开 LiquidSlide。");
    if (op === "window") {
      if (!session.layout) throw Error("当前系统无法并排。");
      return session.layout.request(body.action,body.expected,body.proposed);
    }
    if (op === "legacy-glass") {
      const bound = session, key = bound.layout?.key;
      if (!bound.legacyScan || !key || signal?.aborted) throw Error("请先扫描当前文稿。");
      const result = await windowsAPI.legacy(key, body);
      if (session !== bound || signal?.aborted) throw Error("文稿已切换，请重新扫描。");
      return result;
    }
    if (op === "reply") {
      const request = session.pending.get(body.id);
      if (request?.delivered && request.method === "scanGlass") session.legacyScan = body.error === "此面板不支持该操作。";
      if (request?.delivered) request.finish(body.error ? Error(String(body.error)) : null, body.result);
      return {};
    }
    if (op !== "call" || !methods.has(body.method) || !Array.isArray(body.args)) throw Error("未知的面板操作。");
    if (signal?.aborted) throw Error("面板已关闭。");
    if (session.layout?.key && ["chooseGlass","applyFill","applyShadow","removeOutline"].includes(body.method)) {
      const bound = session;
      const matches = (await windowsAPI.list()).filter(key => key === bound.layout.key);
      if (signal?.aborted || session !== bound || matches.length !== 1)
        throw Error("文稿窗口已变化，请重新选择要连接的窗口。");
    }
    if (session.pending.size >= 12) throw Error("面板正在处理操作，请稍后重试。");
    session.lastUse = now();
    const jobs = session.pending;
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const abort = () => finish(Error("面板已关闭。"));
      const timer = setTimeout(() => finish(Error("PowerPoint 响应超时，请检查当前演示文稿和所选图形。")), body.method === "showAbout" ? Math.max(timeout, 600000) : timeout);
      function finish(error, result) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        jobs.delete(id);
        if (error) reject(error); else resolve({value:result ?? null});
      }
      jobs.set(id,{id,args:body.args,method:body.method,delivered:false,finish});
      work.notify();
      signal?.addEventListener("abort", abort, {once:true});
    });
  };
}
