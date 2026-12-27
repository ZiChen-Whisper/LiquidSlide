// The service owns the document identity, pre-dock position and last frame it wrote.
// Clients may only reserve horizontal space for that document or release it.
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const execute = promisify(execFile);
const automationDenied = "请在系统设置 → 隐私与安全性 → 自动化中允许 LiquidSlide 的本地服务控制 PowerPoint。";
const script = fileURLToPath(new URL("./LiquidSlide.app/Contents/Resources/window.applescript",import.meta.url));
async function runScript(args) {
  try {
    const {stdout} = await execute("/usr/bin/osascript",[script,...args.map(String)],{timeout:6500});
    return stdout.replace(/[\r\n]+$/,"");
  } catch (error) {
    return String(error.stderr).includes("-1743") ? "DENIED" : "ERROR";
  }
}
const same = (a,b) => a.length === b.length && a.every((n,i) => n === b[i]);
function isBounds(value) {
  return Array.isArray(value) && value.length === 4 && value.every(x => Number.isInteger(x) && Math.abs(x) <= 65536)
    && value[2] > value[0] && value[3] > value[1];
}
function decode(raw) {
  const parts = raw.split("\u001f");
  const bounds = parts.slice(0,4).map(Number);
  if (parts.length === 5 && parts[4] && isBounds(bounds)) return {state:"WINDOW",key:parts[4],bounds};
  return {state:["EMPTY","SHOW","DENIED","MOVED","MISSING"].includes(raw) ? raw : "ERROR"};
}
// Share one read across simultaneous dock and picker requests. Never retain
// a completed snapshot across a switch, mutation, or subsequent user refresh.
export function windowReader(run) {
  let reading;
  return async (args, observe) => {
    const [action, key] = args;
    if (action !== "list" && action !== "find") {
      if (action !== "read") reading = undefined;
      return run(args);
    }
    if (!reading) {
      const task = run(["snapshot"]).finally(() => { if (reading === task) reading = undefined; });
      reading = task;
    }
    const raw = await reading;
    if (["EMPTY","ERROR","DENIED","SHOW"].includes(raw)) {
      if (raw === "SHOW" && action === "list") return run(args);
      return raw;
    }
    const rows = raw.split("\u001d");
    const keys = rows.map(row => row.split("\u001f")[4]);
    if (keys.some(id => !id || id.indexOf("\u001e") <= 0)) return "ERROR";
    if (action === "list") return keys.join("\u001d");
    observe?.(keys);
    const matches = rows.filter((_,i) => keys[i] === key);
    return matches.length === 1 ? matches[0] : "MISSING";
  };
}
const powerPoint = windowReader(runScript);
// Read the front document without binding or resizing a workbench session.
export async function readRibbonWindow(run = powerPoint) {
  return decode(await run(["read"])).bounds;
}
export async function listDocumentWindows(run = powerPoint) {
  const rows = await run(["list"]);
  if (rows === "EMPTY" || rows === "") return [];
  if (rows === "DENIED") throw Error(automationDenied);
  const keys = rows.split("\u001d");
  if (!keys.every(key => key.indexOf("\u001e") > 0)) throw Error("无法读取 PowerPoint 窗口。");
  return keys;
}
export async function selectDocumentWindow(key, run = powerPoint, stillWanted = () => true) {
  if ((await listDocumentWindows(run)).filter(item => item === key).length !== 1) throw Error("这个 PowerPoint 窗口已关闭，请重新选择。");
  if (!stillWanted()) return false;
  const encoded = Buffer.from(key,"utf16le").swap16().toString("hex");
  const result = await run(["switch",encoded]);
  if (result === "DENIED") throw Error(automationDenied);
  if (result !== key) throw Error("无法切换文稿，请重新选择。");
}
export function createWindowLayout(run = powerPoint) {
  let firstWindow, capturedAt, previousKeys, candidate;
  function observe(target) {
    return keys => {
      candidate = undefined;
      if (keys.includes(target)) previousKeys = new Set(keys);
      else if (previousKeys?.has(target)) {
        // A newly appearing file is only a hint for the picker. It never
        // replaces the captured key or authorizes writes.
        const added = keys.filter(id => !previousKeys.has(id));
        if (added.length === 1 && keys.length === previousKeys.size) candidate = added[0];
      }
    };
  }
  let key, initialState = "EMPTY", original, written, chain = Promise.resolve();
  function serial(fn) {
    const next = chain.then(fn);
    chain = next.catch(() => {});
    return next;
  }
  async function inspect() {
    if (!key) return {state:initialState};
    if (firstWindow) {
      const first = firstWindow;
      firstWindow = undefined;
      if (Date.now() - capturedAt < 1500) return {state:"WINDOW",bounds:first};
    }
    const info = decode(await run(["find",key], observe(key)));
    return info.key === key ? {state:"WINDOW",bounds:info.bounds} : {state: info.key ? "MISSING" : info.state};
  }
  async function release() {
    if (written && original && !same(written,original)) await run(["resize",key,...written,...original]);
    original = written = undefined;
    return {state:"RELEASED"};
  }
  return {
    // Called only by a ribbon launch. A detached window never guesses the active document.
    get key() { return key; },
    get candidate() { return candidate; },
    capture:(requested) => serial(async () => {
      if (key) return;
      let info = decode(await run(requested ? ["find", requested] : ["read"], requested ? observe(requested) : undefined));
      if (!requested && info.state === "EMPTY") { await delay(120); info = decode(await run(["read"])); }
      key = info.key;
      firstWindow = info.bounds;
      capturedAt = Date.now();
      initialState = info.state;
    }),
    request:(action,expected,proposed) => serial(async () => {
      if (action === "inspect") return inspect();
      if (action === "release") return release();
      if (action !== "dock" || !key || !isBounds(expected) || !isBounds(proposed) ||
          proposed[1] !== expected[1] || proposed[3] !== expected[3] || proposed[2]-proposed[0] > expected[2]-expected[0] ||
          proposed[2]-proposed[0] < 560 || Math.abs(proposed[0]-expected[0]) > expected[2]-expected[0]) {
        throw Error("无效的工作台并排操作。");
      }
      const info = decode(await run(["resize",key,...expected,...proposed]));
      if (info.key !== key) return {state:info.key ? "MISSING" : info.state};
      if (!written || !same(expected,written)) original = expected;
      written = info.bounds;
      return {state:"WINDOW",bounds:info.bounds};
    })
  };
}

// The older Office dispatcher can read the selected shape, but cannot enumerate shapes.
// The bound session supplies the window key. Only a checked selection change crosses this bridge.
const legacyScript = fileURLToPath(new URL("./native/legacy-glass.applescript", import.meta.url));
const cursorParts = row => {
  if (typeof row !== "string" || row.length > 4096 || row.includes("\u001d")) return;
  const fields = row.split("\u001f");
  if (fields.length === 4 && fields.slice(0,3).every(s => /^\d{1,10}$/.test(s))) return fields;
};
export async function legacyGlassWindow(key, body) {
  const args = [legacyScript];
  if (body.action === "candidates") args.push("candidates",key,body.all === true ? "all" : "current");
  else if (body.action === "choose" && cursorParts(body.from) && cursorParts(body.to)) {
    args.push("choose",key,body.from,...cursorParts(body.to));
  } else throw Error("无效的选区。");
  const {stdout} = await execute("/usr/bin/osascript", args, {timeout:60000}).catch(error => {
    if (String(error.stderr).includes("-1743")) throw Error(automationDenied);
    throw Error("无法读取当前页，请回到对应的 PowerPoint 编辑窗口再扫描。");
  });
  const rows = stdout.replace(/\r?\n$/,"").split("\u001d");
  if (rows[0] === "MULTIPLE") throw Error("请先单选一页或一个图形，再扫描。");
  if (!rows.every(cursorParts) || (body.action === "choose" && rows[0] !== body.to))
    throw Error("文稿或选区已变化，请激活已连接的窗口后重新扫描。");
  return {rows};
}
