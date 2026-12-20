// The build of the videos on the worker pool, as the page sees it (client.ts), made from the bag of
// the page on its first use and kept in its `runStorage`. The build starts with the port to the
// narrator of the page and the viewer's kept setting of the voice; the splash shows its first
// steps.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { VoiceChoice } from "aula-voice";

import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageNarratorCapability,
  SettingsCapability,
  ThreadCapability,
} from "../capabilities.ts";
import type { NarratorProgress } from "../narrator/protocol.ts";
import { serveNarrator } from "../narrator/serve.ts";
import { hostRecommended, hostVoices, pageData } from "../page-data.ts";
import { getPoolMemoized, narratorWorkers } from "../pool/page-pool.ts";
import { browserTask } from "../pool/tasks.ts";
import { getSlidesChannelMemoized } from "../render/client.ts";
import { readSettings } from "../settings.ts";
import { getSplashMemoized } from "../splash/splash.ts";
import { choiceOf } from "../ui/state.ts";
import { type BuildClient, type BuildPort, buildClient } from "./client.ts";

const OPEN_BUILD = browserTask("build", "open");

/** Starts the build (build-task.ts) on the worker pool, with the port to the narrator
 * (`narrator`) and the player's setting of the voice at the start: the page's port to it. The
 * build lives in its worker: the task only starts it. An error goes up. */
function openBuild(
  capabilities: Capabilities<
    | ClockCapability
    | FilesCapability
    | HttpCapability
    | LogCapability
    | PageAssetsCapability
    | PageCapability
    | RunStorageCapability
    | ThreadCapability
  >,
  narrator: MessagePort,
  voices: VoiceChoice,
): BuildPort {
  const channel = capabilities.page.channel();
  void getPoolMemoized(capabilities).run(
    OPEN_BUILD,
    {
      port: channel.port1,
      slidePort: getSlidesChannelMemoized(capabilities).port1,
      narrator,
      folder: capabilities.thread.folder,
      voices,
      workers: narratorWorkers(capabilities),
    },
    { affinity: "build" },
  );
  return channel.port2;
}

/** The narrator of the build: the port to give to the build, on whose other end the page answers
 * with `capabilities.narrator`. `progress` gets the start of the first cue and its end. */
function narratorPort(
  capabilities: Capabilities<PageCapability | PageNarratorCapability>,
  progress: (report: NarratorProgress) => void,
): MessagePort {
  const channel = capabilities.page.channel();
  serveNarrator(channel.port1, capabilities.narrator, progress);
  return channel.port2;
}

/** The build of the videos, made on its first use, over the files of the site. It starts with the
 * kept setting of the voice (src/settings.ts, #1024). The splash shows the first cue and the load
 * of the first project. */
export function getBuildClientMemoized(
  capabilities: Capabilities<
    | ClockCapability
    | DocumentCapability
    | FilesCapability
    | HttpCapability
    | LogCapability
    | PageAssetsCapability
    | PageCapability
    | PageNarratorCapability
    | RunStorageCapability
    | SettingsCapability
    | ThreadCapability
  >,
): BuildClient {
  return once(capabilities, "build-client", () => {
    const splash = getSplashMemoized(capabilities);
    const narrator = narratorPort(capabilities, (report) => {
      splash.voice(report.kind === "ready" ? "done" : "start", 0, null);
    });
    const offered = [...pageData(capabilities.document).voices, ...hostVoices(capabilities.document)];
    const voices = choiceOf(
      readSettings(capabilities.settings, offered).narrator,
      hostRecommended(capabilities.document),
    );
    return buildClient(
      openBuild(capabilities, narrator, voices),
      () => capabilities.files.files(),
      (stage) => {
        splash.engine(stage === "engine" ? "project" : "done");
      },
    );
  });
}
