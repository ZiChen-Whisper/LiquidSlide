// Only this local HTTPS origin may use the fixed PowerPoint and settings operations.
import { ribbonStore } from "./ribbon.mjs";
import { watchRibbonConnection, watchRibbonAppearance, officeAppearance } from "./native-service.mjs";
import { serviceApi } from "./service-api.mjs";
import { createSecureServer } from "node:http2";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve, sep, extname } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { homedir } from "node:os";
import { runtimeDrain, watchRuntime } from "./runtime-update.mjs";
const updates = runtimeDrain(() => process.exit(0));
watchRuntime(updates);
const root = await realpath(process.argv[2]);
const certs = join(homedir(), "Library/Application Support/LiquidSlide/tls");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".png": "image/png", ".webp":"image/webp", ".svg": "image/svg+xml", ".css": "text/css" };
const store = ribbonStore(homedir(), await readFile(new URL("./manifest-template.xml", import.meta.url), "utf8"));
const ribbonWatcher = await watchRibbonConnection(() => store.get().language);
const stopAppearanceWatcher = watchRibbonAppearance(updates);
const server = createSecureServer({
  allowHTTP1: true,
  cert: await readFile(join(certs, "localhost.crt")), key: await readFile(join(certs, "localhost.key"))
}, async (req, res) => {
  try {
    const pathname = new URL(req.url, "https://localhost").pathname;
    if (pathname.startsWith("/api/")) {
      // Wait for actual writes and their responses, never the idle Office long polls.
      const idle = pathname === "/api/pending-actions" || pathname === "/api/panel/next";
      const done = idle ? undefined : updates.begin();
      try { await serviceApi(req, res, pathname, store); }
      finally {
        if (done) {
          if (res.writableFinished || res.destroyed) done();
          else res.once("close",done);
        }
      }
      return;
    }
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
    let asset = decodeURIComponent(pathname);
    if (/^\/icons\/open-(16|32|80)\.png$/.test(asset) && await officeAppearance() === "dark") {
      asset = asset.replace("open-", "open-dark-");
    }
    const path = await realpath(resolve(root, "." + asset));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const bytes = await readFile(path);
    res.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : bytes);
  } catch { res.writeHead(404).end(); }
});
server.on("close", () => { ribbonWatcher.close(); stopAppearanceWatcher(); });
server.listen(39831, "127.0.0.1");
