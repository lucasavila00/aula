// The React helpers: Link, useAction and resolve, with a fake inertia capability that records
// its calls.
import type { Capabilities } from "@beff/diy";
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import type { BodyOf, Link as LinkOf } from "../src/index.ts";
import { type Inertia, type InertiaCapability, Link, resolve, useAction } from "../src/react.tsx";

import { app } from "./app.ts";

type AppDecl = typeof app.decl;
type Bag = Capabilities<InertiaCapability<AppDecl>>;

function fakeBag(): {
  readonly capabilities: Bag;
  readonly visits: LinkOf<AppDecl>[];
  readonly posts: { action: string; body: unknown }[];
  readonly finish: () => void;
} {
  const visits: LinkOf<AppDecl>[] = [];
  const posts: { action: string; body: unknown }[] = [];
  let release: (() => void) | null | undefined;
  const inertia: Inertia<AppDecl> = {
    href: (link) => app.href(link),
    visit: (link) => {
      visits.push(link);
    },
    post: async (action, body) => {
      posts.push({ action, body });
      await new Promise<void>((resolvePost) => {
        release = resolvePost;
      });
    },
  };
  return {
    capabilities: { inertia },
    visits,
    posts,
    finish: () => {
      release?.();
    },
  };
}

test("Link has the href of the link, and a plain click is one visit", () => {
  const fake = fakeBag();
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  flushSync(() => {
    root.render(
      createElement(
        Link<AppDecl>,
        {
          capabilities: fake.capabilities,
          to: "/projects/{repository}/drafts/{...branch}",
          params: { repository: "repo", branch: "feat/x" },
        },
        "Draft",
      ),
    );
  });
  const anchor = box.querySelector("a");
  expect(anchor?.getAttribute("href")).toBe("/projects/repo/drafts/feat/x");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  flushSync(() => {
    anchor?.dispatchEvent(click);
  });
  expect(click.defaultPrevented).toBe(true);
  expect(fake.visits).toEqual([
    { to: "/projects/{repository}/drafts/{...branch}", params: { repository: "repo", branch: "feat/x" } },
  ]);
  root.unmount();
  box.remove();
});

test("useAction posts the body, and pending goes true then false", async () => {
  const fake = fakeBag();
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  function Button() {
    const publish = useAction(fake.capabilities, "/actions/draft/publish");
    return createElement(
      "button",
      {
        type: "button",
        onClick: () => {
          void publish.submit({ repository: "r", branch: "b", commit: "c" } satisfies BodyOf<
            AppDecl,
            "/actions/draft/publish"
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
    { action: "/actions/draft/publish", body: { repository: "r", branch: "b", commit: "c" } },
  ]);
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
