// Refuse truncated backgrounds before the installer can replace a working build.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { URL, pathToFileURL } from "node:url";

export function verifyBackground(bytes) {
  if (bytes.length < 30 || bytes.toString("ascii",0,4) !== "RIFF" ||
      bytes.toString("ascii",8,12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw Error("蓝紫色示例背景文件不完整，请重新导出。");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = readFileSync(new URL("./preview-background.webp",import.meta.url));
  const installed = readFileSync(process.argv[2]);
  verifyBackground(installed);
  if (!installed.equals(source)) throw Error("工作台背景与打包资源不一致。");
}
