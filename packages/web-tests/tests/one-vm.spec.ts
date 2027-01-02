// The install of docs/cloud/one-vm.md: deploy/one-vm/ on this computer, with the two images of aula-cloud
// (`pnpm build:cloud-images`). A copy of the folder gets its three files, `.env` and the config file of each server, and a
// `compose.override.yaml` with what a test has in place of the internet: a mail server, an S3 server for the backup, and
// the CDN and the npm registry of cloud-setup.ts. Caddy makes a local certificate for a name of `localhost`.
import { execFile, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer, setGlobalProxyFromEnv } from "node:http";
import { chmod, cp, mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import type { Duplex } from "node:stream";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { promisify } from "node:util";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import { aulaJson, videoIn } from "@beff/aula-cli/test/aula-json";
import { FIXTURES } from "@beff/aula-cli/test/copied-fixture";
import {
  fakeHost,
  fakeNpm,
  findVoice,
  gitOk,
  listening,
  packPackages,
  ROOT,
  signIn,
  tool,
  VERSION,
} from "../cloud-setup.ts";
import { plays } from "../host-page.ts";

const HOST = "aula.localhost";
const APP = `https://${HOST}`;
const AUTH = `https://auth.${HOST}`;
const PERSON = { issuer: `${AUTH}/realms/aula`, user: "bia@example.com", password: "the password of Bia" };
const ADMIN_PASSWORD = "the-password-of-the-admin";
const MAIL = { user: "videos@example.com", password: "the-password-of-the-mail" };
const ORG = "bia";
/** The link id of the video. */
const LINK = "ITzFgZG3dHjaoMiy0VBbgA";

/** The text of `compose.override.yaml`. */
const OVERRIDE = `services:
  caddy: { restart: "no", ports: !override ["127.0.0.1::443"] }
  # No fsync: the disk of a test does not fail.
  postgres: { restart: "no", command: ["postgres", "-c", "fsync=off"] }
  s3: { restart: "no" }
  keycloak:
    restart: "no"
    environment: { KC_TRUSTSTORE_PATHS: /mail/cert.pem }
    volumes: ["./mail:/mail:ro"]
  aula-cloud-bff: &server
    image: aula-cloud-bff
    restart: "no"
    volumes: ["./ca/root.crt:/etc/ssl/certs/ca-certificates.crt:ro"]
    extra_hosts: ["host.docker.internal:host-gateway"]
  aula-cloud-git-build: { <<: *server, image: aula-cloud-git-build }
  mail:
    image: axllent/mailpit:v1.35.1@sha256:1f1a10999bb1ff72519f4d2693b1e08d878dd90f3beeb6abb5ecf1889f960721
    ports: ["127.0.0.1::8025"]
    environment:
      MP_SMTP_BIND_ADDR: 0.0.0.0:587
      MP_SMTP_TLS_CERT: /mail/cert.pem
      MP_SMTP_TLS_KEY: /mail/key.pem
      MP_SMTP_REQUIRE_STARTTLS: "true"
      MP_SMTP_AUTH: ${MAIL.user}:${MAIL.password}
    volumes: ["./mail:/mail:ro"]
  backup-s3:
    image: versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158
    entrypoint: ["sh", "-c", "mkdir -p /data/backups && exec versitygw --quiet posix /data"]
    environment: { ROOT_ACCESS_KEY: backup, ROOT_SECRET_KEY: the-password-of-the-backup }
    # Not a volume: it stays when the test deletes the volumes of the VM.
    user: "${String(process.getuid?.())}:${String(process.getgid?.())}"
    volumes: ["./other-company:/data"]
`;

const ENV = `COMPOSE_PROJECT_NAME=aula-one-vm-test
HOST_NAME=${HOST}
DATABASE_PASSWORD=the-password-of-the-database
S3_PASSWORD=the-password-of-the-files
TOKEN_SIGNING_SECRET=the-signing-secret-of-the-one-vm-test
OIDC_CLIENT_SECRET=the-secret-of-the-client
KEYCLOAK_ADMIN_PASSWORD=${ADMIN_PASSWORD}
SMTP_HOST=mail
SMTP_USER=${MAIL.user}
SMTP_PASSWORD=${MAIL.password}
SMTP_FROM=${MAIL.user}
BACKUP_S3_ENDPOINT=http://backup-s3:7070
BACKUP_S3_REGION=us-east-1
BACKUP_S3_BUCKET=backups
BACKUP_S3_ACCESS_KEY_ID=backup
BACKUP_S3_SECRET_ACCESS_KEY=the-password-of-the-backup
`;

/** The number that an app on a phone shows now for the secret `secret` of Keycloak. */
function codeOf(secret: string): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = (secret.match(/[A-Z2-7]/g) ?? []).map((one) => letters.indexOf(one).toString(2).padStart(5, "0"));
  const bytes = bits.join("").match(/.{8}/g) ?? [];
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2))))
    .update(time)
    .digest();
  const start = (hash.at(-1) ?? 0) & 15;
  return String((hash.readUInt32BE(start) & 0x7f_ff_ff_ff) % 1_000_000).padStart(6, "0");
}

/** The URL of a server of this process, for a container: through the gateway of Docker. */
const inContainer = (url: string) => url.replace("127.0.0.1", "host.docker.internal");

/** A proxy that sends the host names of the VM to the port of Caddy on this computer, and the others to their host.
 * Something on a computer of CI can have the port 443. */
async function vmProxy(caddyPort: () => string) {
  const server = createServer();
  const sockets = new Set<Duplex>();
  server.on("connect", (request, socket, head: Buffer) => {
    const { hostname, port } = new URL(`https://${request.url ?? ""}`);
    const isVm = hostname.endsWith(HOST);
    const there = connect(Number(isVm ? caddyPort() : port || 443), isVm ? "127.0.0.1" : hostname, () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      there.write(head);
      there.pipe(socket).pipe(there);
    });
    sockets.add(socket.on("close", () => there.destroy()));
    there.on("error", () => socket.destroy());
    socket.on("error", () => there.destroy());
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return {
    url,
    [Symbol.asyncDispose]: async () => {
      for (const socket of sockets) socket.destroy();
      await close();
    },
  };
}

/** The folder of the VM, with its files. `fakes` are the CDN and npm. */
async function vmFolder(vm: string, fakes: { cdn: string; npm: string }): Promise<void> {
  await cp(join(ROOT, "deploy/one-vm"), vm, { recursive: true });
  for (const name of ["aula-cloud-bff.jsonc", "aula-cloud-git-build.jsonc"]) {
    const config = await readFile(join(vm, name), "utf8");
    await writeFile(
      join(vm, name),
      config
        .replaceAll("videos.example.com", HOST)
        .replaceAll("you@example.com", PERSON.user)
        .replace(/"cdnUrl": "[^"]+"/, `"cdnUrl": "${fakes.cdn}"`)
        .replace("https://registry.npmjs.org", fakes.npm),
    );
  }
  await writeFile(join(vm, ".env"), ENV);
  await writeFile(join(vm, "compose.override.yaml"), OVERRIDE);
  for (const folder of ["mail", "ca", "other-company"]) await mkdir(join(vm, folder));
  const key = ["-newkey", "rsa:2048", "-nodes", "-keyout", "mail/key.pem", "-out", "mail/cert.pem"];
  const name = ["-days", "2", "-subj", "/CN=mail", "-addext", "subjectAltName=DNS:mail"];
  execFileSync("openssl", ["req", "-x509", ...key, ...name], { cwd: vm, stdio: "ignore" });
  await chmod(join(vm, "mail/key.pem"), 0o644);
}

/** The admin of Keycloak signs in for the first time, sets the code of their phone, and adds `PERSON`, as the page
 * says. */
async function invite(page: Page): Promise<void> {
  await page.goto(`${AUTH}/admin/`);
  await page.locator("#username").fill("admin");
  await page.locator("#password").fill(ADMIN_PASSWORD);
  await page.locator("#kc-login").click();
  await page.getByText("Unable to scan?").click();
  await page.locator("#totp").fill(codeOf((await page.locator("#kc-totp-secret-key").textContent()) ?? ""));
  await page.locator("#saveTOTPBtn").click();
  await page.locator("#email").fill("ana@example.com");
  await page.locator("#firstName").fill("Ana");
  await page.locator("#lastName").fill("Example");
  await page.locator("[type=submit]").click();
  await page.getByRole("link", { name: "Manage realms" }).click();
  await page.getByRole("link", { name: "aula", exact: true }).click();
  await page.getByRole("link", { name: "Users", exact: true }).click();
  await page.getByText("Create new user").click();
  await page.getByRole("textbox", { name: "Email" }).fill(PERSON.user);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("tab", { name: "Credentials" }).click();
  await page.getByRole("button", { name: "Credential Reset" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Menu toggle" }).click();
  await page.getByRole("option", { name: "Update Password" }).click();
  await dialog.getByRole("button", { name: "Send Email" }).click();
  await expect(page.getByText("Email sent to user.")).toBeVisible();
}

/** The link in the one email that the mail server at `mail` has. */
async function linkOfEmail(mail: string): Promise<string> {
  const { messages }: { messages: { ID: string; To: { Address: string }[] }[] } = await (
    await fetch(`${mail}/api/v1/messages`)
  ).json();
  expect(messages.map(({ To }) => To.map(({ Address }) => Address))).toEqual([[PERSON.user]]);
  const { Text }: { Text: string } = await (await fetch(`${mail}/api/v1/message/${messages[0]?.ID ?? ""}`)).json();
  return /https:\S+/.exec(Text)?.[0] ?? "";
}

/** The person opens `link`, chooses a password and writes their name. */
async function choosePassword(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByRole("link", { name: "Click here to proceed" }).click();
  await page.locator("#password-new").fill(PERSON.password);
  await page.locator("#password-confirm").fill(PERSON.password);
  await page.locator("[type=submit]").click();
  await page.locator("#firstName").fill("Bia");
  await page.locator("#lastName").fill("Example");
  await page.locator("[type=submit]").click();
  await expect(page.getByText("Your account has been updated.")).toBeVisible();
}

/** The person signs in to the web app in `page`. */
async function signInToApp(page: Page): Promise<void> {
  await page.goto(`${APP}/login`);
  await page.locator("#username").fill(PERSON.user);
  await page.locator("#password").fill(PERSON.password);
  await page.locator("#kc-login").click();
  await page.waitForURL((url) => url.origin === APP);
}

/** An action of the web app, as the person who signed in in `context`. */
async function act(context: BrowserContext, path: string, data: object): Promise<void> {
  const answer = await context.request.post(`${APP}${path}`, { data, headers: { Origin: APP }, maxRedirects: 0 });
  expect(answer.status(), await answer.text()).toBe(303);
}

/** Writes the project of the fixture first-video in `project`, with its lock file from the npm registry `npm`. */
async function writeProject(project: string, npm: string): Promise<void> {
  await cp(join(FIXTURES, "first-video"), join(project, "first-video"), { recursive: true });
  const write = (file: string, text: string) => writeFile(join(project, file), text);
  await write("theme.ts", "export default {};\n");
  await write(
    "aula.json",
    aulaJson(
      { "first-video": { title: "First Video", linkId: LINK, ...videoIn("first-video", "double-the-side.ts") } },
      { cloud: APP },
    ),
  );
  const dependencies = { "@beff/aula": VERSION, "@beff/aula-cli": VERSION };
  await write("package.json", JSON.stringify({ private: true, type: "module", dependencies }));
  const lock = ["install", "--package-lock-only", "--no-audit", "--no-fund", "--registry", npm];
  // Not `execFileSync`: the registry answers from this process.
  await promisify(execFile)("npm", lock, { cwd: project });
}

test("one VM: an invited person publishes a video, and a backup puts all of it on an empty VM", async ({ browser }) => {
  const { step } = test;
  test.setTimeout(480_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-one-vm-"));
  const vm = join(temp.path, "vm");
  // Not only 127.0.0.1: the containers ask the two fakes too.
  await using cdn = await fakeHost("0.0.0.0");
  await using npm = await fakeNpm("0.0.0.0");
  await vmFolder(vm, { cdn: inContainer(cdn.host.url), npm: inContainer(npm.npm.url) });
  /** Runs a command in the folder of the VM: its output. An error has it too. */
  const run = async (command: string, ...args: string[]): Promise<string> => {
    const { stdout } = await promisify(execFile)(command, args, { cwd: vm });
    return stdout.trim();
  };
  const compose = (...args: string[]) => run("docker", "compose", "--progress", "quiet", ...args);
  let complete = false;
  await using _stopped = {
    [Symbol.asyncDispose]: async () => {
      if (!complete) console.log(await compose("logs", "--no-color", "--tail", "20"));
      await writeFile(test.info().outputPath("one-vm.log"), await compose("logs", "--no-color"));
      await compose("down", "--volumes");
    },
  };
  let caddyPort = "";
  await using proxy = await vmProxy(() => caddyPort);
  setGlobalProxyFromEnv({ https_proxy: proxy.url });
  // Not for 127.0.0.1, which has the callback of the MCP client. Chromium asks no proxy for `.localhost` without `<-loopback>`.
  const browserProxy = { server: proxy.url, bypass: "<-loopback>,127.0.0.1" };
  const newContext = () => browser.newContext({ ignoreHTTPSErrors: true, proxy: browserProxy });
  const isReady = () => expect.poll(async () => (await fetch(`${APP}/health`)).status, { timeout: 60_000 }).toBe(200);
  const watch = `${APP}/${ORG}/v/${LINK}`;
  /** Anyone plays the public link. */
  const linkPlays = async () => {
    await using context = await newContext();
    const page = await context.newPage();
    await page.goto(watch);
    await plays(page);
  };

  const packed = packPackages(temp.path);
  const root = join(vm, "ca/root.crt");
  /** Starts Caddy. The servers and this process then trust its local certificates. */
  const startCaddy = async () => {
    await compose("up", "--detach", "--wait", "caddy");
    caddyPort = (await compose("port", "caddy", "443")).split(":")[1] ?? "";
    const made = "caddy:/data/caddy/pki/authorities/local/root.crt";
    await expect(() => compose("cp", made, root)).toPass({ timeout: 10_000 });
    await chmod(root, 0o644);
    setDefaultCACertificates([...getCACertificates("bundled"), await readFile(root, "utf8")]);
  };
  await step("the VM starts", async () => {
    // Keycloak starts first: it takes the longest, and needs no certificate.
    await compose("up", "--detach", "keycloak");
    await startCaddy();
    await compose("up", "--detach", "--wait");
    await isReady();
    // aula trusts only the certificates of the internet, so a build cannot download the voice from this app.
    await compose("exec", "-T", "aula-cloud-git-build", "mkdir", "-p", "/builds/cache/cdn");
    for (const file of findVoice()) await compose("cp", dirname(file), "aula-cloud-git-build:/builds/cache/cdn/");
  });

  await using person = await newContext();
  const page = await person.newPage();
  await step("the admin invites a person, who chooses a password with the link of the email", async () => {
    await using admin = await newContext();
    await invite(await admin.newPage());
    await choosePassword(page, await linkOfEmail(`http://${await compose("port", "mail", "8025")}`));
    // No admin signs in with only a password.
    const admins = "SELECT username FROM user_entity JOIN realm ON realm.id = realm_id WHERE realm.name = 'master'";
    const query = ["--username", "aula", "--dbname", "keycloak", "--no-align", "--tuples-only", "--command", admins];
    expect(await compose("exec", "-T", "postgres", "psql", ...query)).toBe("admin");
  });

  await step("the person makes an organization, and publishes a video", async () => {
    const { aula, cli, programs } = await packed;
    for (const tgz of [aula, cli, ...programs]) await npm.npm.publish(tgz);
    await signInToApp(page);
    // The config file names the person. Each person then makes their own organization.
    await page.locator(".aula-top-bar").getByRole("button", { name: PERSON.user }).click();
    await page.getByRole("menuitem", { name: "Install Admin Panel" }).click();
    await page.getByRole("switch", { name: "People can make organizations" }).click();
    // A wrong value shows its error at the field, and nothing changes.
    const file = page.getByRole("textbox", { name: "Largest file in a push" });
    await file.fill("0");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(file).toHaveAccessibleDescription("Type a whole number from 1 to 1,000,000.");
    await file.fill("50");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await act(person, "/actions/org/create", { address: ORG, name: "Bia" });
    // The Install Admin Panel has the new organization, and the time of the sign-in.
    await page.getByRole("tab", { name: "Organizations" }).click();
    await page.getByRole("searchbox", { name: "Search organizations" }).fill(ORG);
    await expect(page.getByRole("link", { name: "Bia", exact: true })).toHaveAttribute("href", `/${ORG}`);
    await page.getByRole("tab", { name: "People" }).click();
    const row = page.getByRole("row").filter({ hasText: PERSON.user });
    await expect(row.getByRole("time")).toBeVisible();
    const { access } = await signIn(person, APP, PERSON);
    const { text } = await tool(access, "remote", { address: `${ORG}/first` }, APP);
    const token = /Authorization: Bearer ([^"\s]+)"/.exec(text)?.[1] ?? "";
    const project = join(temp.path, "project");
    await writeProject(project, npm.npm.url);
    gitOk(project, "init", "--quiet", "--initial-branch", "bia-first");
    for (const [name, value] of [
      ["user.name", "Bia"],
      ["user.email", PERSON.user],
      ["http.sslCAInfo", root],
      ["http.proxy", proxy.url],
      ["http.extraHeader", `Authorization: Bearer ${token}`],
    ] as const)
      gitOk(project, "config", name, value);
    gitOk(project, "add", ".");
    gitOk(project, "commit", "--quiet", "--message", "First video");
    // Not `gitOk`: the proxy is in this process.
    await run("git", "-C", project, "push", "--quiet", `${APP}/${ORG}/git/first.git`, "bia-first");
    const commit = gitOk(project, "rev-parse", "HEAD");
    let draft = "";
    await expect(async () => {
      draft = (await tool(access, "draft", { address: `${ORG}/first`, branch: "bia-first" }, APP)).text;
      expect(draft).toMatch(/\n {2}(passed|failed) /);
    }).toPass({ timeout: 120_000, intervals: [500] });
    expect(draft).toMatch(/\n {4}added first-video "[^"]*": https:/);
    await act(person, `/${ORG}/actions/draft/publish`, {
      address: "first",
      branch: "bia-first",
      commit,
      back: `/${ORG}`,
    });
    await act(person, `/${ORG}/actions/project/visibility`, {
      address: "first",
      visibility: "public-unlisted",
      back: `/${ORG}`,
    });
    await linkPlays();
  });

  await step("a backup that fails leaves the servers on", async () => {
    await compose("exec", "-T", "postgres", "mv", "/usr/local/bin/pg_dump", "/usr/local/bin/no-pg_dump");
    await expect(run("./backup.sh")).rejects.toThrow("pg_dump: not found");
    await compose("exec", "-T", "postgres", "mv", "/usr/local/bin/no-pg_dump", "/usr/local/bin/pg_dump");
    await isReady();
  });

  const date = await step("a backup deletes the MP4 files that are too old", async () => {
    const downloads = "/data/aula-cloud/downloads";
    const files = `mkdir -p ${downloads} && touch ${downloads}/new.mp4 && touch -d '2026-01-01 00:00' ${downloads}/old.mp4`;
    await compose("exec", "-T", "s3", "sh", "-c", files);
    const made = /The backup (\S+) is complete\.$/.exec(await run("./backup.sh"))?.[1] ?? "";
    expect(await compose("exec", "-T", "s3", "ls", downloads)).toBe("new.mp4");
    await isReady();
    return made;
  });

  await step("the backup goes only on an empty VM, and brings the video and the person back", async () => {
    await expect(run("./restore.sh", date)).rejects.toThrow("This VM has the data of an install.");
    // The servers and the volumes of an empty VM are new. The container of Keycloak stays: all its data is in Postgres, and a
    // new one first makes its program again. The S3 server of the backup stays too: its data is in a folder.
    await compose("stop");
    await compose("rm", "--force", "caddy", "postgres", "s3", "aula-cloud-bff", "aula-cloud-git-build");
    const volumes = ["caddy", "database", "files", "data", "builds", "backup"];
    await run("docker", "volume", "rm", ...volumes.map((name) => `aula-one-vm-test_${name}`));
    await startCaddy();
    await compose("up", "--detach", "--wait", "backup-s3");
    await run("./restore.sh", date);
    await isReady();
    await linkPlays();
    await using again = await newContext();
    const app = await again.newPage();
    await signInToApp(app);
    await app.goto(`${APP}/${ORG}/projects/first`);
    await expect(app.getByRole("main")).toContainText("First Video");
  });
  complete = true;
});
