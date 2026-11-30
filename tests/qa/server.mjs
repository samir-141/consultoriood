// Private QA process. Acquire the port before preparing Next or signalling readiness.
import { createServer } from "node:http";
import { once } from "node:events";

const origin = "http://127.0.0.1:3321";
const localFetch = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== origin) throw new Error("QA blocked outbound fetch");
  return localFetch(input, { ...options, redirect: "error" });
};
const next = (await import("next")).default;
const app = next({ dev: false, hostname: "127.0.0.1", port: 3321 });
const handler = app.getRequestHandler();
const server = createServer((req, res) => {
  if (new URL(req.url, origin).pathname === "/api/reniec") {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false }));
    return;
  }
  return handler(req, res);
});
server.listen(3321, "127.0.0.1");
await once(server, "listening");
await app.prepare();
process.send("ready");
