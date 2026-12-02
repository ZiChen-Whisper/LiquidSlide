// Only this local HTTPS origin may use the fixed PowerPoint and settings operations.
import { ribbonStore } from "./ribbon.mjs";
import { serviceApi } from "./service-api.mjs";
import { createServer } from "node:https";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve, sep, extname } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { homedir } from "node:os";
const root = await realpath(process.argv[2]);
const certs = join(homedir(), "Library/Application Support/LiquidSlide/tls");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const store = ribbonStore(homedir(), await readFile(new URL("./manifest-template.xml", import.meta.url), "utf8"));
const server = createServer({
  cert: await readFile(join(certs, "localhost.crt")), key: await readFile(join(certs, "localhost.key"))
}, async (req, res) => {
  try {
    const pathname = new URL(req.url, "https://localhost").pathname;
    if (pathname.startsWith("/api/")) { await serviceApi(req, res, pathname, store); return; }
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
    const path = await realpath(resolve(root, "." + decodeURIComponent(new URL(req.url, "https://localhost").pathname)));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const bytes = await readFile(path);
    res.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : bytes);
  } catch { res.writeHead(404).end(); }
});
server.listen(39831, "127.0.0.1");
