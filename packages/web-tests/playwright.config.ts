import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

import { type Browser, CLOUD_GROUPS, GROUPS, runsIn, selectedGroups } from "./groups.ts";
import { BASE_PATH, BASE_SITE, FIXTURES_SITE, ISOLATION_SITE, OFFLINE_SITE, PAGES_SITE } from "./sites.ts";

const node = 8765;
const spanish = 8771;
const pages = 8766;
const site = 8767;
const base = 8768;
const offline = 8769;
const isolation = new URL(ISOLATION_SITE).port;
/** The Vite config of the preview servers of the built sites: it sends the isolation headers, as
 * `aula web` does (vite-preview.config.ts). The isolation server below has none. */
const previewConfig = fileURLToPath(new URL("vite-preview.config.ts", import.meta.url));

// The web app in Chromium, Firefox and WebKit (the engine of Safari). `aula web` and `aula site`
// serve the same files (ADR 04): shared.spec.ts runs on `aula web` (the node group); the files of
// the site are checked by site.test.ts of @beff/aula-cli and isolation.spec.ts plays its videos.
// - "node": `aula web` in fixtures. shared.spec.ts, and what only `aula web` does: the files of its
//   asset cache (node.spec.ts: the page narrates with the real aula-voice worker, with the weight
//   file from the server; voices.spec.ts and settings-menu.spec.ts; pool.spec.ts;
//   responsive.spec.ts: the layout of the page on a phone, a tablet and a desktop).
//   The HTTP answers of `aula web` (its routes, headers and files) need no browser: web.test.ts of
//   @beff/aula-cli checks them.
// - "edit": the same server as "node" (`aula web` in fixtures, its port), after the node project of
//   its browser. Its tests (edit.spec.ts) write broken chapter and kit files into fixtures/ while
//   that server serves them (#1304), so nothing may read it while a file is broken. The other
//   groups read built sites, not those files, so they can run next to it.
// - "pages": the site of fixtures/pages/. Its tests put a fake narrator in
//   place of the narrator worker (aula-voice), so CI downloads no model.
// - "site": the site of the fixtures, made by `aula site` in fixtures.
//   playback.spec.ts plays one example on it through each path of the player, with a fake
//   narrator that the test controls; isolation.spec.ts (on its own server, with no isolation
//   headers) the service worker of a static host and the error screen of a page that is not
//   isolated, and voices-site.spec.ts the same error. seek-bar.spec.ts checks the ready parts of the seek bar;
//   no-dispose.spec.ts builds a video with no `Symbol.dispose`, as in Safari (#1047); speed.spec.ts
//   plays a video at 2× (#1151); downloads.spec.ts serves the site from a server of its own that
//   breaks the answer for the weight file (#1530); bundles.spec.ts serves the bundle of a video from
//   another folder, or with a manifest that the player refuses; player-package.spec.ts plays two
//   bundles from the built page under another path, as a host of players serves it;
//   library.spec.ts the page of a series and the link "All videos" (#1642).
// - "cloud", "cloud-app" and "cloud-drafts": aula-cloud, with the site of the fixtures, one test
//   at a time (it uses the ports of `wrangler dev` and Keycloak) in one worker, which packs the
//   packages and starts Keycloak one time (cloud-setup.ts). Each test makes an install of the
//   packed @beff/aula-cloud from its example/ and `aula-cloud wrangler`, runs `wrangler dev` with a
//   Keycloak in Docker, and pushes repositories in git, which the app builds in Containers
//   (cloud-flow.ts). cloud.spec.ts checks the tokens, the pushes and the builds; cloud-app.spec.ts
//   plays the builds in the web app and in the cards of `show` and publishes them;
//   cloud-drafts.spec.ts shows the drafts, merges them into main and signs out. They are the first
//   groups: the slowest.
// - "base": the site of fixtures/series, served under a base path (`--base`). routes.spec.ts
//   opens the URL of each video, and moves back and forward between the list and the videos;
//   deep-links.spec.ts opens the links to a chapter and a time.
// - "offline": the site of a project with music, made with `aula site --copy-assets`.
//   offline.spec.ts plays it with the real narrator and the hosts of aula blocked (#958).
//
// build-sites.ts builds the sites that the selected groups read, all at the same time, before
// Playwright starts (the `test` script, and a step of CI). Here `vite preview` only serves them,
// and only the servers of the selected groups start: a site that is not built stops its server
// with an error.
// The sites are served by `vite preview` with `appType: "mpa"` (aula-player's vite.ts): as a static
// host, it answers a path that is not a file of the site with 404, not with a page.
//
// A project is `<group>-<browser>`, for example `pages-firefox`. `--project '*-firefox'` runs all
// the tests in one browser. groups.ts lists the spec files of each group, the browsers of each
// file, and the packages that each group tests: CI runs only the groups that a change affects.
// Chromium's headless shell, like Safari, refuses unmuted play() without a user gesture, so the
// autoplay test means something there too.
const BROWSERS: readonly [Browser, (typeof devices)[string]][] = [
  ["chromium", devices["Desktop Chrome"]],
  ["firefox", devices["Desktop Firefox"]],
  ["webkit", devices["Desktop Safari"]],
];

/** The server of each group (groups.ts has its files, its browsers and the packages it tests). */
const SERVERS: Readonly<Record<string, { port: number | string; path?: string | null | undefined }>> = {
  cloud: { port: site },
  "cloud-app": { port: site },
  "cloud-drafts": { port: site },
  node: { port: node },
  edit: { port: node },
  pages: { port: pages },
  site: { port: site },
  base: { port: base, path: BASE_PATH },
  offline: { port: offline },
};

/** The groups that the run selects: only the servers that their projects read start. */
const SELECTED = selectedGroups([
  ...process.argv.slice(2),
  ...(process.env.SELECT?.split(/\s+/).filter(Boolean) ?? []),
]);
const usesServerOf = (...groups: readonly string[]): boolean =>
  SELECTED == null || groups.some((group) => SELECTED.has(group));

/** A C preload for Chromium's Linux address tracker: its multicast NETLINK subscription sees the
 * Docker interfaces that the containers of the cloud test create and remove, and Chromium aborts
 * requests in flight (over loopback too) with `net::ERR_NETWORK_CHANGED`. Refusing the
 * subscription leaves the address tracker in its forced-online fallback, so the cloud tests do
 * not lose a page or module fetch while `wrangler dev` starts or stops a Container. Other
 * sockets and a NETLINK bind without groups keep their behavior. */
const NETWORK_CHANGE_PRELOAD = String.raw`
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <linux/netlink.h>
#include <stddef.h>
#include <sys/socket.h>

typedef int (*bind_fn)(int, const struct sockaddr *, socklen_t);

int bind(int fd, const struct sockaddr *addr, socklen_t len) {
  static bind_fn real = NULL;
  if (real == NULL) {
    real = (bind_fn)dlsym(RTLD_NEXT, "bind");
  }
  if (addr != NULL && addr->sa_family == AF_NETLINK && len >= sizeof(struct sockaddr_nl)) {
    const struct sockaddr_nl *nl = (const struct sockaddr_nl *)addr;
    if (nl->nl_groups != 0) {
      errno = EACCES;
      return -1;
    }
  }
  return real(fd, addr, len);
}
`;

/** The compiled preload of the cloud project on Linux, or null when cc cannot build it
 * (the tests then run as before, without protection from Docker network changes). */
function networkChangePreload(): string | null | undefined {
  if (process.platform !== "linux") return null;
  const hash = createHash("sha256").update(`${process.arch}\n${NETWORK_CHANGE_PRELOAD}`).digest("hex").slice(0, 16);
  const library = join(tmpdir(), `aula-chromium-network-change-${hash}.so`);
  if (existsSync(library)) return library;
  const source = join(tmpdir(), `aula-chromium-network-change-${hash}-${String(process.pid)}.c`);
  const pending = `${library}.${String(process.pid)}.tmp`;
  writeFileSync(source, NETWORK_CHANGE_PRELOAD);
  const compiled = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", pending, source, "-ldl"], {
    encoding: "utf8",
  });
  rmSync(source, { force: true });
  if (compiled.status !== 0) {
    rmSync(pending, { force: true });
    console.warn(
      `playwright.config.ts: no Chromium network-change preload (${compiled.error?.message ?? compiled.stderr.trim()})`,
    );
    return null;
  }
  renameSync(pending, library);
  return library;
}

/** The cloud groups start Docker Containers during their tests: Chromium must ignore the machine's
 * interface changes (groups.ts runs each cloud group in a shard of its own for the same reason). */
const CLOUD_PRELOAD = usesServerOf(...CLOUD_GROUPS) ? networkChangePreload() : undefined;

export default defineConfig({
  testDir: "tests",
  // A stuck test fails after 1 minute. The slowest test with no limit of its own takes about 40 s
  // in CI; a test that needs more (a build from scratch, a long playback) sets its own limit.
  timeout: 60_000,
  // In CI, the job of one shard of one browser, setup included, fails after 10 minutes (#966). A
  // run that hangs stops here first, with the names of its tests. A local run of every browser
  // takes longer: no limit there.
  globalTimeout: process.env.CI ? 8.5 * 60_000 : 0,
  workers: 1,
  // Each step with its time: the log of CI shows where a slow test spends it.
  reporter: [["list", { printSteps: true }]],
  // A service worker (the cross-origin isolation of #933) hides the page's requests from
  // `page.route`, and loads the page again one time. Only isolation.spec.ts allows it. The
  // preview servers send the isolation headers (vite-preview.config.ts), so their pages are
  // isolated with the service workers blocked.
  use: { trace: "retain-on-failure", serviceWorkers: "block" },
  projects: BROWSERS.flatMap(([browser, device]) =>
    GROUPS.flatMap(({ name, testMatch, after, workers }) => {
      const server = SERVERS[name];
      if (server == null) throw new Error(`playwright.config.ts: the group ${name} of groups.ts has no server here`);
      const { port, path } = server;
      const files = testMatch.filter((file) => runsIn(file, browser));
      if (files.length === 0) return [];
      return [
        {
          name: `${name}-${browser}`,
          ...(after != null ? { dependencies: [`${after}-${browser}`] } : {}),
          ...(workers != null ? { workers } : {}),
          testMatch: files,
          use: {
            ...device,
            baseURL: `http://127.0.0.1:${String(port)}${path ?? "/"}`,
            ...(CLOUD_GROUPS.includes(name) && browser === "chromium" && CLOUD_PRELOAD != null
              ? {
                  launchOptions: {
                    env: {
                      ...process.env,
                      LD_PRELOAD:
                        process.env.LD_PRELOAD == null ? CLOUD_PRELOAD : `${CLOUD_PRELOAD}:${process.env.LD_PRELOAD}`,
                    },
                  },
                }
              : {}),
          },
        },
      ];
    }),
  ),
  webServer: [
    ...(usesServerOf("node", "edit")
      ? [
          {
            command: `pnpm aula web --port ${String(node)}`,
            cwd: "../../fixtures",
            url: `http://127.0.0.1:${String(node)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 120_000,
          },
          {
            command: `pnpm aula web --port ${String(spanish)}`,
            cwd: "../../fixtures/language-es",
            url: `http://127.0.0.1:${String(spanish)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 120_000,
          },
        ]
      : []),
    ...(usesServerOf("pages")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${PAGES_SITE} --port ${String(pages)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(pages)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("site")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${FIXTURES_SITE} --port ${String(site)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(site)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
          // The site of the fixtures with no isolation headers, as a static host serves it: only
          // isolation.spec.ts and voices-site.spec.ts use it (through ISOLATION_SITE).
          {
            command: `pnpm --dir packages/aula-player exec vite preview --outDir ${FIXTURES_SITE} --port ${isolation} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: ISOLATION_SITE,
            reuseExistingServer: false,
            stdout: "pipe" as const,
          },
        ]
      : []),
    ...(usesServerOf("base")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${BASE_SITE} --base ${BASE_PATH} --port ${String(base)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(base)}${BASE_PATH}`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
    ...(usesServerOf("offline")
      ? [
          {
            command: `pnpm --dir packages/aula-player exec vite preview --config ${previewConfig} --outDir ${OFFLINE_SITE} --port ${String(offline)} --strictPort --bypass-lock --host 127.0.0.1`,
            cwd: "../..",
            url: `http://127.0.0.1:${String(offline)}/`,
            reuseExistingServer: false,
            stdout: "pipe" as const,
            timeout: 60_000,
          },
        ]
      : []),
  ],
});
