// The entry file of the page: builds the capabilities once (the Node server's routes, time,
// Web Audio) and starts the page. Only this file touches the browser's globals.

import { Capabilities } from "@beff/diy";

import type { AudioCapability, BuildCapability, ClockCapability, FilesCapability } from "./capabilities.ts";
import { http } from "./http.ts";
import { start } from "./start.ts";
import { Page } from "./view.ts";
import { webAudio } from "./webaudio.ts";

const capabilities = Capabilities.create<AudioCapability | BuildCapability | ClockCapability | FilesCapability>({
  ...http((url, init) => fetch(url, init)),
  clock: { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
  audio: webAudio(() => new AudioContext()),
});

void start(capabilities, new Page(document), (callback) => requestAnimationFrame(callback)).list();
