import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MacHostAdapter } from "./MacHostAdapter";
import { createCompanionOpener } from "./companionRuntime";
import { localService } from "./service";

vi.mock("./service", () => ({ localService: vi.fn() }));
const service = vi.mocked(localService);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("localStorage", { length: 0 });
  vi.stubGlobal("Office", { addin: { showAsTaskpane: vi.fn().mockResolvedValue(undefined) } });
});
afterEach(() => { service.mockReset(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("starts receiving only after a ribbon open, replies to the requesting deck and stops on detach", async () => {
  const host = { inspectSelection: vi.fn().mockResolvedValue({ shape: {id:"42",slideId:"s"} }) };
  const open = createCompanionOpener(host as unknown as MacHostAdapter);
  expect(service).not.toHaveBeenCalled();
  service.mockResolvedValueOnce({}).mockResolvedValueOnce({ id: "a", method: "inspectSelection", args: [] })
    .mockResolvedValueOnce({}).mockResolvedValueOnce({ detached: true });
  await open();
  await vi.advanceTimersByTimeAsync(500);
  const client = (service.mock.calls[0][1] as {client: string}).client;
  expect(service.mock.calls).toEqual([
    ["panel/open", {client}], ["panel/next", {client,wait:true}],
    ["panel/reply", {client, id:"a", result:{shape:{id:"42",slideId:"s"}}, error:undefined}],
    ["panel/next", {client,wait:true}]
  ]);
  expect(host.inspectSelection).toHaveBeenCalledTimes(1);
  expect(Office.addin.showAsTaskpane).not.toHaveBeenCalled();
});

it("reports native launch failures without reopening a sidebar", async () => {
  service.mockRejectedValueOnce(new Error("missing app"));
  const open = createCompanionOpener({} as MacHostAdapter);
  await expect(open("preferences")).rejects.toThrow("missing app");
  expect(service.mock.calls[0][1]).toMatchObject({destination:"preferences"});
  expect(Office.addin.showAsTaskpane).not.toHaveBeenCalled();
  expect(service).toHaveBeenCalledTimes(1);
});

it("rejects arbitrary dispatch names and strips unknown preference fields", async () => {
  const host = {setPreferences:vi.fn().mockResolvedValue(undefined)};
  const open = createCompanionOpener(host as unknown as MacHostAdapter);
  service.mockResolvedValueOnce({})
    .mockResolvedValueOnce({id:"bad", method:"constructor",args:[]}).mockResolvedValueOnce({})
    .mockResolvedValueOnce({id:"prefs",method:"setPreferences",args:[{language:"en",theme:"dark",pins:["bad"]}]}).mockResolvedValueOnce({})
    .mockResolvedValueOnce({detached:true});
  await open();
  await vi.advanceTimersByTimeAsync(100);
  expect(service.mock.calls[2][1]).toMatchObject({id:"bad",error:"此面板不支持该操作。"});
  expect(host.setPreferences).toHaveBeenCalledWith({ language:"en", theme:"dark" });
});

it("blocks writes to a renamed document until a new explicit connection", async () => {
  const host = { applyFill: vi.fn() };
  const doc = {url:"/old.pptx"};
  vi.stubGlobal("Office", {context:{document:doc}});
  const open = createCompanionOpener(host as unknown as MacHostAdapter);
  service.mockResolvedValueOnce({}).mockImplementationOnce(async () => {
    doc.url = "/new.pptx";
    return {id:"a",method:"applyFill",args:[{id:"1",slideId:"s"},"png",{schemaVersion:1}]};
  }).mockResolvedValueOnce({}).mockResolvedValueOnce({detached:true});
  await open();
  await vi.advanceTimersByTimeAsync(500);
  expect(host.applyFill).not.toHaveBeenCalled();
  expect(service.mock.calls[2][1]).toMatchObject({id:"a",error:expect.stringContaining("另存为")});
});
