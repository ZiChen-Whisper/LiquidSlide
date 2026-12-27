import { createPanelBroker } from "./panel-broker.mjs";
import { renderSnapshot, fillShape, refreshPins, pendingClick, studioClick, ribbonWakeup, pendingActivation } from "./native-service.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";
import { arch } from "node:os";
const execute = promisify(execFile);
const origin = "https://localhost:39831";
export async function latestRelease() {
  const options = { signal: globalThis.AbortSignal.timeout(10000), headers: { "User-Agent": "LiquidSlide-Mac" } };
  let url = "https://api.github.com/repos/ZiChen-Whisper/LiquidSlide/releases?per_page=100";
  while (url) {
    const response = await globalThis.fetch(url, options);
    if (!response.ok) throw Error("GitHub HTTP " + response.status);
    const releases = await response.json();
    const release = releases.find(item => !item.draft && !item.prerelease && /^v\d+\.\d+\.\d+$/.test(item.tag_name)
      && item.assets.some(asset => /^LiquidSlide-Mac(?:-[\d.]+)?\.zip$/i.test(asset.name)));
    if (release) return { version: release.tag_name.slice(1) };
    url = response.headers.get("link")?.match(/<([^>]+)>; rel="next"/)?.[1];
  }
  return { version: null };
}
function nativeError(error, fallback) {
  const detail = String(error.stderr || error.message || "");
  if (detail.includes("-1743")) return Error("请在系统设置 → 隐私与安全性 → 自动化中允许 LiquidSlide 的本地服务控制 PowerPoint。");
  if (detail.includes("LS_SELECTION_CHANGED") || /^5\s/.test(detail)) return Error("图形或选区已变化，请重新应用。");
  return Error(fallback);
}

const panel = createPanelBroker();
let settingsQueue = Promise.resolve();
export async function serviceApi(req, res, path, store) {
  const authority = req.headers[":authority"] ?? req.headers.host;
  if (req.method !== "POST" || authority !== "localhost:39831" ||
      (req.headers.host !== undefined && req.headers.host !== authority) || req.headers.origin !== origin ||
      req.headers["x-liquidslide"] !== "1" || req.headers["content-type"] !== "application/json") {
    res.writeHead(403).end(); return;
  }
  const respond = (status, data) => res.writeHead(status, {"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(data));
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (["/api/render","/api/fill","/api/panel/call","/api/panel/reply"].includes(path) ? 96 : 4) * 1024 * 1024) { respond(413, {error:"请求数据过大。"}); return; }
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (path === "/api/material-feedback") {
      const {stage,token,duration} = body;
      if (!["applying","applied","failed"].includes(stage) ||
          typeof token !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(token) ||
          !Number.isInteger(duration) || duration < 0 || duration > 600000) throw Error("无效的操作状态。");
      const app = fileURLToPath(new URL("./LiquidSlide.app",import.meta.url));
      await execute("/usr/bin/open",["-g","-a",app,"liquidslide://feedback/"+token+"/"+stage+"/"+duration],{timeout:3500});
      respond(200,{});
      return;
    }
    if (path === "/api/panel/activation") {
      respond(200,await pendingActivation(body.nonce));
      return;
    }
    if (path.startsWith("/api/panel/")) {
      const cancel = new globalThis.AbortController();
      const disconnect = () => cancel.abort();
      res.once("close", disconnect);
      try {
        const result = await panel(path.slice("/api/panel/".length), body, cancel.signal);
        if (!res.destroyed) respond(200, result);
      } finally { res.off("close", disconnect); }
      return;
    }
    if (path === "/api/state") { respond(200,{ ...store.get(), architecture:arch() }); return; }
    if (path === "/api/render") {
      try { respond(200,await renderSnapshot(body.snapshot)); }
      catch (error) { throw nativeError(error,"无法生成幻灯片背景，请重新读取选区后再试。"); }
      return;
    }
    if (path === "/api/fill") {
      try { respond(200,await fillShape(body)); }
      catch (error) { throw nativeError(error,"PowerPoint 未能填充图形，请确认已启用 LiquidSlide 原生加载项后重试。"); }
      return;
    }
    if (path === "/api/pending-actions") {
      const observed = ribbonWakeup.revision;
      const read = () => Promise.all([studioClick(body.document), pendingClick()]);
      let [ribbon, shortcut] = await read();
      if (body.wait && !ribbon.token && !ribbon.needsTag && !shortcut.token) {
        const cancel = new globalThis.AbortController();
        const disconnect = () => cancel.abort();
        res.once("close", disconnect);
        try { if (!res.destroyed) await ribbonWakeup.wait(observed, cancel.signal); }
        finally { res.off("close", disconnect); }
        if (res.destroyed) return;
        [ribbon, shortcut] = await read();
      }
      respond(200,{ribbon,shortcut}); return;
    }
    if (path === "/api/ribbon-click") { respond(200,await studioClick(body.document,body.token)); return; }
    if (path === "/api/shortcut") { respond(200,await pendingClick(body.token)); return; }
    if (path === "/api/settings") {
      const transaction = settingsQueue.then(async () => {
        const before = store.get();
        const next = store.update(body);
        const pinsChanged = Object.hasOwn(body,"pins") || Object.hasOwn(body,"icons");
        if ((pinsChanged && next !== before) || before.language !== next.language) {
          try { await refreshPins(next.pins,next.language); }
          catch (error) {
            store.update(pinsChanged ? {pins:before.pins.map(pin => ({...pin,ribbonIcon:pin.ribbonIcon ?? null}))} : {language:before.language,theme:before.theme});
            await refreshPins(before.pins,before.language).catch(() => {});
            throw error;
          }
        }
        return next;
      });
      settingsQueue = transaction.catch(() => {});
      const next = await transaction;
      respond(200,next); return;
    }
    if (path === "/api/update") { respond(200,await latestRelease()); return; }
    if (path === "/api/shadow" && typeof body.marker === "string" && /^LiquidSlide-[a-f0-9-]{36}$/.test(body.marker)) {
      const script = fileURLToPath(new URL("./native/shadow.applescript",import.meta.url));
      try { await execute("/usr/bin/osascript",[script,body.marker], {timeout:25000}); }
      catch (error) { throw nativeError(error,"PowerPoint 未能添加阴影，请选择一个可填充的图形后重试。"); }
      respond(200,{ok:true}); return;
    }
    respond(404,{error:"未知操作。"});
  } catch (e) { respond(400,{error:e.message || String(e)}); }
}
