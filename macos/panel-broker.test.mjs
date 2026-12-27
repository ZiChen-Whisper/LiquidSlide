import { expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { createPanelBroker } from "./panel-broker.mjs";

test("companion writes are delivered once and only to the originating presentation", async () => {
  const broker = createPanelBroker(async () => {});
  const client = randomUUID(), other = randomUUID();
  await broker("open",{client});
  const result = broker("call",{client,method:"applyFill",args:[{id:"3"},"sample",{}]});
  expect(await broker("next",{client:other})).toEqual({detached:true});
  const request = await broker("next",{client});
  expect(request.method).toBe("applyFill");
  expect(await broker("next",{client})).toEqual({});
  await expect(broker("reply",{client:other,id:request.id,result:false})).rejects.toThrow();
  await broker("reply",{client,id:request.id,result:true});
  expect(await result).toEqual({value:true});
  await expect(broker("call",{client,method:"constructor",args:[]})).rejects.toThrow();
});
test("client handover, failed launches and cancellation are bounded", async () => {
  const client = randomUUID(), other = randomUUID(), bad = randomUUID();
  const broker = createPanelBroker(async id => { if (id===bad) throw Error("missing app"); });
  await broker("open",{client});
  await expect(broker("open",{client:bad})).rejects.toThrow();
  expect(await broker("status",{client})).toEqual({active:true});
  const result = expect(broker("call",{client,method:"inspectSelection",args:[]})).rejects.toThrow();
  await broker("open",{client:other});
  await result;
  const controller = new globalThis.AbortController();
  const abandoned = expect(broker("call",{client:other,method:"applyShadow",args:[{}]},controller.signal)).rejects.toThrow();
  controller.abort();
  await abandoned;
  expect(await broker("next",{client:other})).toEqual({});
  expect(await broker("status",{client})).toEqual({active:false});
});
test("an inactive window detaches without allowing other clients to claim its work", async () => {
  let clock = 100;
  const client = randomUUID(), broker = createPanelBroker(async () => {},500,()=>clock);
  await broker("open",{client});
  clock += 120001;
  expect(await broker("next",{client})).toEqual({detached:true});
});

test("docking binds the clicked document and restores only frames the service wrote", async () => {
  const {createWindowLayout} = await import("./panel-window.mjs");
  const original = [0,33,1470,899], narrow = [0,33,1133,899], moved = [0,33,1000,800];
  const windows = new Map([["a",original],["b",original]]);
  let focused = "a";
  const launch = async (client,layout) => {
    layout ??= createWindowLayout(async ([op,id,...values]) => {
      const key = op === "read" ? focused : id;
      const current = windows.get(key);
      if (!current) return "MISSING";
      if (op === "resize") {
        if (!current.every((n,i) => values[i] === n)) return "MOVED";
        windows.set(key,values.slice(4));
      }
      return [...windows.get(key),key].join("\u001f");
    });
    await layout.capture();
    return layout;
  };
  const a = randomUUID(), b = randomUUID(), broker = createPanelBroker(launch);
  const command = (client,action,expected,proposed) => broker("window",{client,action,expected,proposed});
  await broker("open",{client:a});
  focused = "b";
  await command(a,"dock",original,narrow);
  expect(windows.get("a")).toEqual(narrow);
  expect(windows.get("b")).toEqual(original);
  await broker("open",{client:b});
  expect(windows.get("a")).toEqual(original);
  await expect(command(a,"dock",original,narrow)).rejects.toThrow();
  await expect(command(b,"dock",original,[0,100,1000,800])).rejects.toThrow();
  await command(b,"dock",original,narrow);
  windows.set("b",moved);
  await command(b,"release");
  expect(windows.get("b")).toEqual(moved);
});

test("auxiliary destinations reuse the current document and reject unknown windows", async () => {
  const calls = [];
  const layout = {};
  const handle = createPanelBroker(async (...args) => { calls.push(args); return layout; });
  const client = "b5c527a6-1c0a-4c10-a24e-b88e0eb9f556";
  await handle("open", { client, destination:"preferences" });
  await handle("open", { client, destination:"about" });
  await expect(handle("open", { client, destination:"anything" })).rejects.toThrow("未知的窗口");
  expect(calls).toEqual([[client,undefined,"preferences"],[client,layout,"about"]]);
});

test("an idle presentation receives the next queued command immediately and a disconnected receiver cannot consume it", async () => {
  const client = randomUUID();
  const broker = createPanelBroker(async () => {});
  await broker("open",{client});
  const cancel = new globalThis.AbortController();
  const disconnected = broker("next",{client,wait:true},cancel.signal);
  cancel.abort();
  expect(await disconnected).toEqual({});
  const waiting = broker("next",{client,wait:true});
  const done = broker("call",{client,method:"captureSelection",args:[]});
  const job = await waiting;
  expect(job.method).toBe("captureSelection");
  await broker("reply",{client,id:job.id,result:"scene"});
  await expect(done).resolves.toEqual({value:"scene"});
});

test("a docked panel stays connected while WebKit's controls are in the background", async () => {
  let clock = 0;
  const client = randomUUID(), layout = {request:async () => ({state:"WINDOW"})};
  const broker = createPanelBroker(async () => layout,500,() => clock);
  await broker("open",{client});
  for (let i = 0; i < 4; i++) {
    clock += 60000;
    expect(await broker("window",{client,action:"inspect"})).toEqual({state:"WINDOW"});
    expect(await broker("status",{client})).toEqual({active:true});
  }
});

test("a delayed ribbon action captures its original window even after another window takes focus", async () => {
  const {createWindowLayout} = await import("./panel-window.mjs");
  const calls = [];
  const layout = createWindowLayout(async args => {
    calls.push(args);
    return [0, 40, 960, 720, args[1]].join("\u001f");
  });
  const original = "/presentations/A.pptx\u001eA";
  await layout.capture(original);
  expect(calls).toEqual([["find", original]]);
  expect(layout.key).toBe(original);
});

test("only an empty PowerPoint window collection is presented as no open documents", async () => {
  const {listDocumentWindows} = await import("./panel-window.mjs");
  for (const state of ["EMPTY", ""]) expect(await listDocumentWindows(async () => state)).toEqual([]);
  const keys = ["/资料/A.pptx\u001eA", "/资料/B.pptx\u001eB"];
  expect(await listDocumentWindows(async () => keys.join("\u001d"))).toEqual(keys);
  await expect(listDocumentWindows(async () => "DENIED")).rejects.toThrow("自动化");
  for (const raw of ["ERROR", "unexpected", keys[0] + "\u001dINVALID"]) {
    await expect(listDocumentWindows(async () => raw)).rejects.toThrow("窗口");
  }
});

test("an app update replaces the running executable, ordinary writes and temporary disappearance do not", async () => {
  const {runtimeReplaced} = await import("./runtime-update.mjs");
  const original = {dev:1,ino:77,mode:0o100755};
  expect(runtimeReplaced(original,{...original,mtimeMs:99})).toBe(false);
  expect(runtimeReplaced(original,{dev:0,ino:0,mode:0})).toBe(false);
  expect(runtimeReplaced(original,{...original,ino:81,mode:0o100644})).toBe(false);
  expect(runtimeReplaced(original,{...original,ino:81})).toBe(true);
  expect(runtimeReplaced(original,{...original,dev:2})).toBe(true);
});

test("a runtime swap waits for the active write and never repeats or cancels it", async () => {
  const {runtimeDrain} = await import("./runtime-update.mjs");
  let restarts = 0;
  const drain = runtimeDrain(() => { restarts++; });
  const done = drain.begin();
  const done2 = drain.begin();
  drain.replace();
  drain.replace();
  done2();
  expect(restarts).toBe(0);
  done();
  expect(restarts).toBe(1);
  drain.replace();
  expect(restarts).toBe(1);
});

test("reopening the same runtime after a failed capture binds the recovered document", async () => {
  const {createWindowLayout} = await import("./panel-window.mjs");
  const key = "/资料/A.pptx\u001eA", client = randomUUID();
  let ready = false;
  const layout = createWindowLayout(async () => ready ? [0,33,1133,880,key].join("\u001f") : "DENIED");
  const broker = createPanelBroker(async (_, existing, destination, requested) => {
    await layout.capture(requested); return layout;
  });
  await broker("open",{client,windowKey:key});
  expect(await broker("status",{client})).toEqual({active:true});
  expect(await broker("window",{client,action:"inspect"})).toEqual({state:"DENIED"});
  ready = true;
  await broker("open",{client,windowKey:key});
  expect(await broker("status",{client})).toMatchObject({active:true,windowKey:key});
  expect(await broker("window",{client,action:"inspect"})).toMatchObject({state:"WINDOW"});
});

test("a pending launch cannot announce a connection until the requested window is verified", async () => {
  const client = randomUUID(), key = "/slides/A.pptx\u001eA";
  let confirm;
  const lookup = new Promise(resolve => { confirm = resolve; });
  const handle = createPanelBroker(() => lookup);
  const opening = handle("open",{client,windowKey:key});
  const status = handle("status",{client});
  confirm({key});
  await opening;
  expect(await status).toEqual({active:true,windowKey:key});
});

test("a transiently missing dock target recovers by its own key, not the other front window", async () => {
  const {createWindowLayout} = await import("./panel-window.mjs");
  const key = "/slides/A.pptx\u001eA", other = "/slides/B.pptx\u001eB";
  const states = [key, null, other, key];
  const layout = createWindowLayout(async ([operation, requested]) => {
    expect([operation, requested]).toEqual(["find",key]);
    const found = states.shift();
    return found ? [0,33,1000,800,found].join("\u001f") : "MISSING";
  });
  await layout.capture(key);
  for (const state of ["WINDOW","MISSING","MISSING","WINDOW"]) {
    expect((await layout.request("inspect")).state).toBe(state);
  }
  expect(layout.key).toBe(key);
});

test("switching checks the actual active presentation and caption, even for two views of one file", async () => {
  const {selectDocumentWindow} = await import("./panel-window.mjs");
  const a = "/演示.pptx\u001e演示:1", b = "/演示.pptx\u001e演示:2";
  const commands = [];
  const select = current => selectDocumentWindow(b, async args => {
    commands.push(args[0]);
    if (args[0] === "list") return [a,b].join("\u001d");
    return current;
  });
  await expect(select(b)).resolves.toBeUndefined();
  await expect(select(a)).rejects.toThrow("切换");
  await expect(select("DENIED")).rejects.toThrow("自动化");
  expect(commands).toEqual(["list","switch","list","switch","list","switch"]);
  await expect(selectDocumentWindow(b, async () => a)).rejects.toThrow("已关闭");
});

test("concurrent reads share only the in-flight PowerPoint snapshot, never writes", async () => {
  const {windowReader} = await import("./panel-window.mjs");
  let runs = 0;
  const key = "/file.pptx\u001efile";
  const read = windowReader(async () => { runs++; return [0,0,900,700,key].join("\u001f"); });
  const [list, found] = await Promise.all([read(["list"]),read(["find",key])]);
  expect(list).toBe(key);
  expect(found.split("\u001f").pop()).toBe(key);
  expect(runs).toBe(1);
  await read(["list"]); expect(runs).toBe(2);
});

test("automatic recovery requires a single exact window and cannot take over an active session", async () => {
  const key = "/file.pptx\u001efile", client = randomUUID(), other = randomUUID();
  let windows = [key,key], picked = 0;
  const broker = createPanelBroker(async () => ({key}), 5000, Date.now, {
    list:async () => windows, select:async () => { picked++; }
  });
  expect(await broker("recover",{client, windowKey:key})).toEqual({started:false});
  windows = [key];
  expect(await broker("recover",{client,windowKey:key})).toEqual({started:true});
  expect(await broker("recover",{client,windowKey:key})).toEqual({started:false});
  await broker("open",{client:other});
  expect(await broker("recover",{client,windowKey:key})).toEqual({started:false});
  expect(picked).toBe(1);
});

test("a manual switch racing recovery always wins", async () => {
  const key = "/a.pptx\u001ea", client = randomUUID();
  let release, picked = 0;
  const waiting = new Promise(resolve => { release = resolve; });
  const broker = createPanelBroker(async () => ({}), 5000, Date.now, {
    list:() => waiting, select:async () => { picked++; }
  });
  const restore = broker("recover",{client,windowKey:key});
  await broker("open",{client:randomUUID()});
  release([key]);
  expect(await restore).toEqual({started:false});
  expect(picked).toBe(0);
});

test("recovery cannot activate a stale PowerPoint window after the final scan", async () => {
  const key = "/file.pptx\u001efile";
  const {selectDocumentWindow} = await import("./panel-window.mjs");
  const calls = [];
  await expect(selectDocumentWindow(key, async ([action]) => { calls.push(action); return key; }, () => false)).resolves.toBe(false);
  expect(calls).toEqual(["list"]);
});

test("Save As suggests the one added window but refuses to write to it", async () => {
  const {createWindowLayout,windowReader} = await import("./panel-window.mjs");
  const client = randomUUID(), a = "/a.pptx\u001ea", b = "/b.pptx\u001eb", c = "/c.pptx\u001ec";
  let keys = [a,b];
  const read = windowReader(async () => keys.map(key => [0,0,800,600,key].join("\u001f")).join("\u001d"));
  const layout = createWindowLayout(read);
  await layout.capture(a);
  const handle = createPanelBroker(async () => layout,5000,Date.now,{list:async()=>keys});
  await handle("open",{client,windowKey:a});
  await handle("window",{client,action:"inspect"});
  keys = [b,c];
  expect(await handle("window",{client,action:"inspect"})).toMatchObject({state:"MISSING"});
  expect(await handle("documents",{client})).toEqual({windows:keys,current:null,candidate:c});
  await expect(handle("call",{client,method:"applyFill",args:[]})).rejects.toThrow("文稿窗口已变化");
  expect(await handle("next",{client})).toEqual({});
  expect(layout.key).toBe(a);
  keys = [b,c,a];
  expect(await handle("window",{client,action:"inspect"})).toMatchObject({state:"WINDOW"});
  expect(await handle("documents",{client})).toEqual({windows:keys,current:a});
});
test("one window with invalid dimensions does not hide other presentations", async () => {
  const {windowReader} = await import("./panel-window.mjs");
  const a = "/a.pptx\u001ea", b = "/b.pptx\u001eb";
  const good = [0,0,800,600,b].join("\u001f");
  const read = windowReader(async()=>[[0,0,0,0,a].join("\u001f"),good].join("\u001d"));
  expect(await read(["list"])).toBe([a,b].join("\u001d"));
  expect(await read(["find",b])).toBe(good);
});

test("only a bound legacy scan may select a layer, and a caller cannot replace the window key", async () => {
  const key = "current\u001eCurrent", client = randomUUID(), other = randomUUID();
  const calls = [];
  const broker = createPanelBroker(async () => ({key}),500,Date.now,{
    legacy: async windowKey => { calls.push(windowKey); return {rows:[]}; }
  });
  await broker("open",{client});
  const request = {client,action:"candidates",windowKey:"wrong"};
  await expect(broker("legacy-glass",request)).rejects.toThrow();
  const call = expect(broker("call",{client,method:"scanGlass",args:[false]})).rejects.toThrow("不支持");
  const {id} = await broker("next",{client});
  await broker("reply",{client,id,error:"此面板不支持该操作。"});
  await call;
  await expect(broker("legacy-glass",{...request,client:other})).rejects.toThrow();
  await broker("legacy-glass",request);
  expect(calls).toEqual([key]);
});
