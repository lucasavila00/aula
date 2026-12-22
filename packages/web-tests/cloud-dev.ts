// `node cloud-dev.ts <install> <CDN origin> <npm registry>`: `wrangler dev` of the cloud tests
// (cloud-setup.ts), in the folder of the install. The command `wrangler dev` cannot give the Worker
// another network, so this uses the API of Wrangler under it: each request of the Worker goes through
// `outboundService`, which sends those of npm's registry to the registry of the tests. The Worker does not
// know it.
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const [install = "", cdn = "", npm = ""] = process.argv.slice(2);

const wrangler: unknown = await import(pathToFileURL(join(install, "node_modules/wrangler/wrangler-dist/cli.js")).href);
const start: unknown = Reflect.get(Object(wrangler), "unstable_startWorker");
if (typeof start !== "function") throw new Error("Wrangler's API has no unstable_startWorker");

const worker: unknown = await Reflect.apply(start, wrangler, [
  {
    config: join(install, ".aula-cloud/wrangler.jsonc"),
    bindings: { HOSTED_ORIGIN: { type: "plain_text", value: cdn } },
    dev: {
      server: { hostname: "127.0.0.1", port: 8787 },
      inspector: false,
      persist: join(install, ".wrangler/state"),
      // The Worker sees the real local origins (the app and the media origin are two host names),
      // not the host of the first route of the generated config.
      inferOriginFromRoutes: false,
      containerBuildId: String(process.pid),
      outboundService: (request: Request) => {
        const url = new URL(request.url);
        const to = url.host === "registry.npmjs.org" ? `${npm}${url.pathname}${url.search}` : url.href;
        // The Worker follows a redirect itself.
        return fetch(to, new Request(request, { redirect: "manual" }));
      },
    },
  },
]);
await Reflect.get(Object(worker), "ready");
console.log("The cloud Worker is ready");
