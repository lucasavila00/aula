// `node cloud-dev.ts <install> <CDN origin> <npm registry> <GitHub>`: `wrangler dev` of the cloud tests
// (cloud-setup.ts). It runs in the folder of the install, where Wrangler finds its config and .dev.vars.
// The command `wrangler dev` cannot give the Worker another network, so this uses the API of Wrangler
// under it: each request of the Worker goes through `outboundService`, which sends those of npm's
// registry and of GitHub to the servers of the tests. The Worker does not know it.
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const [install = "", cdn = "", npm = "", github = ""] = process.argv.slice(2);

const wrangler: unknown = await import(pathToFileURL(join(install, "node_modules/wrangler/wrangler-dist/cli.js")).href);
const start: unknown = Reflect.get(Object(wrangler), "unstable_startWorker");
if (typeof start !== "function") throw new Error("Wrangler's API has no unstable_startWorker");

const worker: unknown = await Reflect.apply(start, wrangler, [
  {
    bindings: { HOSTED_ORIGIN: { type: "plain_text", value: cdn } },
    dev: {
      server: { hostname: "127.0.0.1", port: 8787 },
      inspector: false,
      persist: join(install, ".wrangler/state"),
      // The Worker sees the real local origins (the app and the media origin are two host names),
      // not the host of the first route of the generated config.
      inferOriginFromRoutes: false,
      containerBuildId: String(process.pid),
      outboundService: ({ url: asked, method, headers, body }: Request) => {
        const { host, pathname, search } = new URL(asked);
        const sent = new Headers([...headers].filter(([name]) => name !== "host"));
        // The Worker follows a redirect itself.
        const init = { method, headers: sent, body, redirect: "manual", duplex: "half" } as const;
        const instead = host === "registry.npmjs.org" ? npm : host === "github.com" ? github : null;
        return fetch(instead == null ? asked : `${instead}${pathname}${search}`, init);
      },
    },
  },
]);
await Reflect.get(Object(worker), "ready");
console.log("The cloud Worker is ready");
