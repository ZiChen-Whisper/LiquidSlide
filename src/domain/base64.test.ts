import { Buffer } from "node:buffer";
import { afterEach, expect, it, vi } from "vitest";
import { decodeBase64, encodeBase64 } from "./base64";

afterEach(() => vi.unstubAllGlobals());

it.each(["host", "fallback"])("round-trips slide bytes with the %s codec", mode => {
  if (mode === "fallback") {
    class LegacyBytes extends Uint8Array {}
    Object.defineProperty(LegacyBytes, "fromBase64", { value: undefined });
    Object.defineProperty(LegacyBytes.prototype, "toBase64", { value: undefined });
    vi.stubGlobal("Uint8Array", LegacyBytes);
  }
  for (const length of [0, 1, 2, 16383, 16384, 16385, 65537]) {
    const source = new Uint8Array(length);
    for (let i = 0; i < length; i++) source[i] = i % 256;
    const expected = Buffer.from(source).toString("base64");
    expect(encodeBase64(source)).toBe(expected);
    expect(Buffer.from(decodeBase64(expected)).equals(Buffer.from(source))).toBe(true);
  }
});
