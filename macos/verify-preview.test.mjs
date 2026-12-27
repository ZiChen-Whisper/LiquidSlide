import { URL } from "node:url";
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { verifyBackground } from "./verify-preview.mjs";

test("ships the blue-violet preview at full dimensions and catches incomplete copies", () => {
  const bytes = readFileSync(new URL("./preview-background.webp",import.meta.url));
  verifyBackground(bytes);
  expect(bytes.toString("ascii",12,16)).toBe("VP8 ");
  expect(bytes.readUInt16LE(26) & 0x3fff).toBe(1536);
  expect(bytes.readUInt16LE(28) & 0x3fff).toBe(1024);
  expect(bytes.length).toBeLessThan(600*1024);
  expect(() => verifyBackground(bytes.subarray(0,-1))).toThrow("不完整");
});
