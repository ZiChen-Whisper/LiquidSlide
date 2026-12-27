import { expect, test } from "vitest";
import { Readable } from "node:stream";
import { Buffer } from "node:buffer";
import { serviceApi } from "./service-api.mjs";

test.each([
  [{host: "localhost:39831"}, 200],
  [{":authority": "localhost:39831"}, 200],
  [{":authority": "localhost:39831", host: "other"}, 403],
  [{":authority": "other"}, 403],
  [{":authority": "localhost:39831", origin: "https://other"}, 403]
])("validates the local authority for Office HTTP/1 and HTTP/2 requests %o", async (headers, expected) => {
  const req = Readable.from([Buffer.from("{}")]);
  req.method = "POST";
  req.headers = { origin: "https://localhost:39831", "content-type": "application/json", "x-liquidslide": "1", ...headers };
  const res = { status: 0, writeHead(code) { this.status = code; return this; }, end() {} };
  await serviceApi(req, res, "/api/state", { get: () => ({}) });
  expect(res.status).toBe(expected);
});
