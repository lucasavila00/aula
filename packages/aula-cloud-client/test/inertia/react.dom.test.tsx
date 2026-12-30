// The React helpers: InertiaLink, useAction and resolve, with a fake inertia capability that records
// its calls.
import type { Capabilities } from "@beff/diy";
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import type { BodyOf } from "../../src/inertia/index.ts";
import {
  type Inertia,
  type InertiaCapability,
  inertia,
  InertiaLink,
  resolve,
  type InertiaRouter,
  useAction,
} from "../../src/inertia/react.tsx";

import { app } from "./app.ts";

type AppDecl = typeof app.decl;
type Bag = Capabilities<InertiaCapability<AppDecl>>;

function fakeBag(): {
  readonly capabilities: Bag;
  readonly visits: string[];
  readonly posts: { action: string; body: unknown }[];
  readonly finish: () => void;
} {
  const visits: string[] = [];
  const posts: { action: string; body: unknown }[] = [];
  let release: (() => void) | null | undefined;
  const capability: Inertia<AppDecl> = {
    href: (link) => app.href(link),
    visit: (url) => {
      visits.push(url);
    },
    visitQuery: () => {},
    replace: () => {},
    push: () => {},
    post: async (action, _params, body) => {
      posts.push({ action, body });
      await new Promise<void>((resolvePost) => {
        release = resolvePost;
      });
    },
  };
  return {
    capabilities: { inertia: capability },
    visits,
    posts,
    finish: () => {
      release?.();
    },
  };
}

test("InertiaLink has the href of the link, and a plain click is one visit", () => {
  const fake = fakeBag();
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  flushSync(() => {
    root.render(
      createElement(
        InertiaLink<AppDecl>,
        {
          capabilities: fake.capabilities,
          to: "/projects/{project}/drafts/{...branch}",
          params: { project: "maths", branch: "feat/x" },
        },
        "Draft",
      ),
    );
  });
  const anchor = box.querySelector("a");
  expect(anchor?.getAttribute("href")).toBe("/projects/maths/drafts/feat/x");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  flushSync(() => {
    anchor?.dispatchEvent(click);
  });
  expect(click.defaultPrevented).toBe(true);
  expect(fake.visits).toEqual(["/projects/maths/drafts/feat/x"]);
  root.unmount();
  box.remove();
});

test("InertiaLink follows a link of the server as it is", () => {
  const fake = fakeBag();
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  const link = "/projects/maths/jobs/@abc/a%20b/3?at=%40one";
  flushSync(() => {
    root.render(createElement(InertiaLink<AppDecl>, { capabilities: fake.capabilities, href: link }, "Job"));
  });
  const anchor = box.querySelector("a");
  expect(anchor?.getAttribute("href")).toBe(link);
  flushSync(() => {
    anchor?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  });
  expect(fake.visits).toEqual([link]);
  root.unmount();
  box.remove();
});

test("useAction posts the body, and pending goes true then false", async () => {
  const fake = fakeBag();
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  function Button() {
    const publish = useAction(fake.capabilities, "/{org}/actions/draft/publish", { org: "acme" });
    return createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          void publish.submit({ project: "r", branch: "b", commit: "c" } satisfies BodyOf<
            AppDecl,
            "/{org}/actions/draft/publish"
          >);
        },
      },
      publish.pending ? "Wait" : "Publish",
    );
  }
  flushSync(() => {
    root.render(createElement(Button));
  });
  expect(box.querySelector("button")?.textContent).toBe("Publish");
  flushSync(() => {
    box.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await Promise.resolve();
  flushSync(() => {
    root.render(createElement(Button));
  });
  expect(box.querySelector("button")?.textContent).toBe("Wait");
  fake.finish();
  await Promise.resolve();
  await Promise.resolve();
  flushSync(() => {
    root.render(createElement(Button));
  });
  expect(box.querySelector("button")?.textContent).toBe("Publish");
  expect(fake.posts).toEqual([
    { action: "/{org}/actions/draft/publish", body: { project: "r", branch: "b", commit: "c" } },
  ]);
  root.unmount();
  box.remove();
});

test("useAction over Inertia's router stays pending until the visit finishes", async () => {
  // Inertia's `router.post` returns at once: the visit ends later, in `onFinish`.
  const posts: { url: string | null | undefined; data: unknown; preserveScroll: unknown; finish: () => void }[] = [];
  const router: InertiaRouter = {
    visit: () => {},
    replace: () => {},
    push: () => {},
    cancelAll: () => {},
    post: (url, data, options) => {
      posts.push({
        url: typeof url === "string" ? url : null,
        data,
        preserveScroll: options?.preserveScroll,
        // The visit of the test: Inertia gives the visit to `onFinish`; this test reads none of it.
        finish: () => options?.onFinish?.(Object.create(null)),
      });
    },
  };
  let callerFinished = 0;
  const capabilities: Bag = { inertia: inertia(app, router, () => "http://app.test/") };
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  function Button() {
    const publish = useAction(capabilities, "/{org}/actions/draft/publish", { org: "acme" });
    return createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          void publish.submit(
            { project: "r", branch: "b", commit: "c" },
            {
              preserveScroll: true,
              onFinish: () => {
                callerFinished += 1;
              },
            },
          );
        },
      },
      publish.pending ? "Wait" : "Publish",
    );
  }
  flushSync(() => {
    root.render(createElement(Button));
  });
  flushSync(() => {
    box.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  flushSync(() => {
    root.render(createElement(Button));
  });
  expect(box.querySelector("button")?.textContent).toBe("Wait");
  expect(posts.map(({ url, data, preserveScroll }) => [url, data, preserveScroll])).toEqual([
    ["/acme/actions/draft/publish", { project: "r", branch: "b", commit: "c" }, true],
  ]);
  flushSync(() => {
    posts[0]?.finish();
  });
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  flushSync(() => {
    root.render(createElement(Button));
  });
  expect(callerFinished).toBe(1);
  expect(box.querySelector("button")?.textContent).toBe("Publish");
  root.unmount();
  box.remove();
});

test("resolve gives the bag to the page and throws for props of the wrong type", () => {
  const fake = fakeBag();
  const pages = {
    Home: ({ title, capabilities }: { title: string; capabilities: Bag }) =>
      createElement(
        "p",
        null,
        `${title}:${capabilities === fake.capabilities && capabilities.inertia.href({ to: "/" }) === "/" ? "bag" : "no"}`,
      ),
    Branch: () => null,
    Commits: () => null,
    Job: () => null,
    Error: () => null,
  };
  const resolvePage = resolve(fake.capabilities, app, pages);
  const Home = resolvePage("Home");
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  flushSync(() => {
    root.render(createElement(Home, { title: "Hi" }) as ReactNode);
  });
  expect(box.textContent).toBe("Hi:bag");
  expect(() => {
    void Home({ title: 1 });
  }).toThrow(/the page Home got props that are not of its type:/);
  root.unmount();
  box.remove();
});
