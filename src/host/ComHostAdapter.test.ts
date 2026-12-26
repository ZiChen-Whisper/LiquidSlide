import { afterEach, describe, expect, it, vi } from "vitest";
import { ComHostAdapter } from "./ComHostAdapter";

afterEach(() => { vi.unstubAllGlobals(); });

describe("shared WebView request routing", () => {
  it("delivers reversed concurrent replies to the correct adapter", async () => {
    const sent: Array<{ id: number; type: string }> = [];
    const listeners: Array<(event: { data: unknown }) => void> = [];
    vi.stubGlobal("window", {
      setTimeout, clearTimeout,
      chrome: { webview: {
        postMessage: (message: { id: number; type: string }) => sent.push(message),
        addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => listeners.push(listener),
      } },
    });
    const preferences = new ComHostAdapter(), workspace = new ComHostAdapter();
    const read = preferences.getPreferences(), sync = workspace.syncShortcuts([]);
    expect(sent[0].id).not.toBe(sent[1].id);
    const reply = (id: number, result: unknown) => listeners.forEach(listener => listener({ data: { id, ok: true, result } }));
    reply(sent[1].id, true);
    reply(sent[0].id, { language: "en", theme: "dark" });
    await expect(read).resolves.toEqual({ language: "en", theme: "dark" });
    await expect(sync).resolves.toBeUndefined();
  });
});
