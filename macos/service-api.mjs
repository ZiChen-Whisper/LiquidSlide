import { renderSnapshot, fillShape, refreshPins, pendingClick } from "./native-service.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";
import { arch } from "node:os";
const execute = promisify(execFile);
const origin = "https://localhost:39831";
const github = "https://github.com/ZiChen-Whisper/LiquidSlide/releases/latest";
export async function latestRelease() {
  const options = { signal: globalThis.AbortSignal.timeout(10000), headers: { "User-Agent":"LiquidSlide-Mac" } };
  const response = await globalThis.fetch("https://api.github.com/repos/ZiChen-Whisper/LiquidSlide/releases/latest", options);
  let tag;
  if (response.ok) tag = (await response.json()).tag_name;
  else if ([403,429].includes(response.status)) {
    const page = await globalThis.fetch(github, options);
    if (!page.ok) throw Error("GitHub HTTP " + page.status);
    tag = new URL(page.url).pathname.split("/tag/")[1] || (await page.text()).match(/releases\/tag\/(v?\d+(?:\.\d+){1,3})/i)?.[1];
  } else throw Error("GitHub HTTP " + response.status);
  if (typeof tag !== "string" || !/^v?\d+(?:\.\d+){1,3}$/i.test(tag)) throw Error("无法识别 GitHub 版本号。");
  return { version: tag.replace(/^v/i,"") };
}
let settingsQueue = Promise.resolve();
export async function serviceApi(req, res, path, store) {
  if (req.method !== "POST" || req.headers.host !== "localhost:39831" || req.headers.origin !== origin ||
      req.headers["x-liquidslide"] !== "1" || req.headers["content-type"] !== "application/json") {
    res.writeHead(403).end(); return;
  }
  const respond = (status, data) => res.writeHead(status, {"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(data));
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (["/api/render","/api/fill"].includes(path) ? 96 : 4) * 1024 * 1024) { respond(413, {error:"请求数据过大。"}); return; }
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (path === "/api/state") { respond(200,{ ...store.get(), architecture:arch() }); return; }
    if (path === "/api/render") { respond(200,await renderSnapshot(body.snapshot)); return; }
    if (path === "/api/fill") { respond(200,await fillShape(body)); return; }
    if (path === "/api/shortcut") { respond(200,await pendingClick(body.token)); return; }
    if (path === "/api/settings") {
      const transaction = settingsQueue.then(async () => {
        const before = store.get();
        const next = store.update(body);
        if (Object.hasOwn(body,"pins")) {
          try { await refreshPins(next.pins); }
          catch (error) {
            store.update({pins:before.pins});
            await refreshPins(before.pins).catch(() => {});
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
      catch (e) {
        if (String(e.stderr).includes("-1743")) throw Error("请在系统设置 → 隐私与安全性 → 自动化中允许 LiquidSlide 的本地服务控制 PowerPoint。");
        throw Error(e.stderr?.trim() || "PowerPoint 未完成阴影操作。");
      }
      respond(200,{ok:true}); return;
    }
    respond(404,{error:"未知操作。"});
  } catch (e) { respond(400,{error:e.message || String(e)}); }
}
