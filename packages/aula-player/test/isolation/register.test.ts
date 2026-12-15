import { expect, test } from "vitest";

import {
  RELOAD_MARK,
  registerIsolation,
  type IsolationContainer,
  type IsolationPage,
  type IsolationRegistration,
  type IsolationWorker,
} from "../../src/isolation/register.ts";

/** A service worker that the test moves from state to state. */
class FakeWorker implements IsolationWorker {
  state = "installing";
  private readonly listeners: (() => void)[] = [];
  addEventListener(_type: "statechange", listener: () => void): void {
    this.listeners.push(listener);
  }
  move(state: string): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

/** The service worker container of a page: `register` gives `registration`, or fails. */
class FakeContainer implements IsolationContainer {
  controller: unknown = null;
  registered: string[] = [];
  private readonly listeners: (() => void)[] = [];
  private readonly registration: IsolationRegistration | null | undefined;
  constructor(registration: IsolationRegistration | null | undefined) {
    this.registration = registration;
  }
  register(url: string): Promise<IsolationRegistration | undefined | null> {
    this.registered.push(url);
    return this.registration == null ? Promise.reject(new Error("refused")) : Promise.resolve(this.registration);
  }
  addEventListener(_type: "controllerchange", listener: () => void): void {
    this.listeners.push(listener);
  }
  control(): void {
    this.controller = {};
    for (const listener of this.listeners) listener();
  }
}

/** A page with `container`, and what it did: its loads again, its downloads and its failures. Its
 * document's baseURI is the site root, as a real video page's `<base href="../">` pins it there,
 * so `isolation.js` registers at the site root. */
function fakePage(
  container: FakeContainer | undefined | null,
  options: { isolated?: boolean | null | undefined; frame?: boolean | null | undefined },
) {
  const storage = new Map<string, string>();
  const done = { reloads: 0, downloads: 0, failed: 0 };
  const attributes = new Map<string, string>();
  const self = {};
  const page: IsolationPage = {
    crossOriginIsolated: options.isolated === true,
    isSecureContext: true,
    top: options.frame === true ? {} : self,
    self,
    navigator: container == null ? {} : { serviceWorker: container },
    sessionStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => {
        storage.set(key, value);
      },
    },
    document: {
      baseURI: "https://example.org/videos/",
      documentElement: {
        setAttribute: (name, value) => {
          attributes.set(name, value);
        },
      },
    },
    location: {
      reload: () => {
        done.reloads += 1;
      },
    },
  };
  const download = (): void => {
    done.downloads += 1;
  };
  const failed = (): void => {
    done.failed += 1;
  };
  return { page, done, download, failed, storage, attributes };
}

/** Lets the promise callbacks of the page run. */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
}

test("an isolated page downloads at once and registers no worker", () => {
  const container = new FakeContainer({ installing: new FakeWorker(), waiting: null });
  const { page, done, download, failed } = fakePage(container, { isolated: true });
  registerIsolation(page, download, failed);
  expect(done).toEqual({ reloads: 0, downloads: 1, failed: 0 });
  expect(container.registered).toEqual([]);
});

test("a page with no service workers, or in a frame, fails at once, downloads nothing and never loads again", () => {
  for (const [container, frame] of [
    [undefined, false],
    [new FakeContainer({ installing: new FakeWorker(), waiting: null }), true],
  ] as const) {
    const { page, done, download, failed } = fakePage(container, { frame });
    registerIsolation(page, download, failed);
    expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
    expect(container?.registered ?? []).toEqual([]);
  }
});

test("a first visit registers the worker at the site root, does not download or fail, and loads again when the worker controls it", async () => {
  const worker = new FakeWorker();
  const container = new FakeContainer({ installing: worker, waiting: null });
  const { page, done, download, failed, storage, attributes } = fakePage(container, {});
  registerIsolation(page, download, failed);
  await settled();
  expect(container.registered).toEqual(["https://example.org/videos/isolation.js"]);
  expect(attributes.has(RELOAD_MARK)).toBe(false);
  expect(done).toEqual({ reloads: 0, downloads: 0, failed: 0 });
  container.control();
  worker.move("activated");
  expect(done).toEqual({ reloads: 1, downloads: 0, failed: 0 });
  expect(storage.get("/videos/aula-isolation-reload")).toBe("1");
  // The errors of the work that the reload stops show no error screen (#1149).
  expect(attributes.has(RELOAD_MARK)).toBe(true);
});

test("after one load again, the page never loads again: not isolated, it fails", () => {
  const container = new FakeContainer({ installing: null, waiting: null });
  container.controller = {};
  const { page, done, download, failed, storage } = fakePage(container, {});
  storage.set("/videos/aula-isolation-reload", "1");
  registerIsolation(page, download, failed);
  expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
});

test("a failed registration, a worker that fails, or one that never controls the page: the page fails and does not load again", async () => {
  {
    const { page, done, download, failed } = fakePage(new FakeContainer(null), {});
    registerIsolation(page, download, failed);
    await settled();
    expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
  }
  {
    const worker = new FakeWorker();
    const { page, done, download, failed } = fakePage(new FakeContainer({ installing: worker, waiting: null }), {});
    registerIsolation(page, download, failed);
    await settled();
    worker.move("redundant");
    expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
  }
  {
    const worker = new FakeWorker();
    const { page, done, download, failed } = fakePage(new FakeContainer({ installing: worker, waiting: null }), {});
    registerIsolation(page, download, failed);
    await settled();
    worker.move("activated");
    expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
  }
});

test("a hard reload (the worker is active but does not control the page) fails and does not load again", async () => {
  const { page, done, download, failed } = fakePage(new FakeContainer({ installing: null, waiting: null }), {});
  registerIsolation(page, download, failed);
  await settled();
  expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
});

test("a page that a worker controls but that is not isolated loads again one time, without downloading or failing", () => {
  const container = new FakeContainer({ installing: null, waiting: null });
  container.controller = {};
  const { page, done, download, failed } = fakePage(container, {});
  registerIsolation(page, download, failed);
  expect(done).toEqual({ reloads: 1, downloads: 0, failed: 0 });
});

test("a register that gives no registration (service workers blocked by a tool) fails and does not load again", async () => {
  const { page, done, download, failed } = fakePage(new FakeContainer(undefined), {});
  registerIsolation(page, download, failed);
  await settled();
  expect(done).toEqual({ reloads: 0, downloads: 0, failed: 1 });
});

test("the flag of another site of the origin in the tab does not stop this site's load again (#1528)", () => {
  const container = new FakeContainer({ installing: null, waiting: null });
  container.controller = {};
  const { page, done, download, failed, storage } = fakePage(container, {});
  storage.set("/other/aula-isolation-reload", "1");
  registerIsolation(page, download, failed);
  expect(done).toEqual({ reloads: 1, downloads: 0, failed: 0 });
  expect(storage.get("/videos/aula-isolation-reload")).toBe("1");
});
