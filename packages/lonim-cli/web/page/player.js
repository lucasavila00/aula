// The player of `lonim web`: one video, played while it is built.
//
// The server computes the timeline (`/progress/<slug>`: the chapters with their start
// seconds, the video's `duration`, the `ready` ranges), the status line and the error,
// and decides what to build next; this file only plays, and reports seeks
// (`POST /watch/<slug>/seek?t=`). Each built section's narration (`NNNN.wav`) is
// scheduled at its chapter's start on one Web Audio clock, so consecutive sections play
// with no gap, and on every animation frame the player shows the Lottie frame of the
// section at the clock's time. Playback waits where a section is not built yet, like a
// video buffering.
"use strict";
(() => {
  const POLL_MS = 500;
  /** Seconds between scheduling and the first sample, so no section starts late. */
  const LEAD = 0.03;

  const main = document.querySelector("main");
  const box = main.querySelector(".player");
  const stage = box.querySelector(".stage");
  const playButton = box.querySelector(".play");
  const seek = box.querySelector(".seek");
  const ticks = box.querySelector(".ticks");
  const time = box.querySelector(".time");
  const mute = box.querySelector(".mute");
  const volume = box.querySelector(".volume");
  const alert = main.querySelector(".error");
  const chapterList = main.querySelector(".chapters");
  const statusbar = document.querySelector(".statusbar");

  let context = null;
  let gain = null;
  /** The video being watched: its slug, the server's timeline and, per built section
   * loaded so far (by index), its audio buffer and Lottie animation. */
  let video = null;
  /** The clock: video second `anchor` at context time `anchorAt` while `running`. */
  let anchor = 0;
  let anchorAt = 0;
  let running = false;
  /** The last section scheduled while running. */
  let through = -1;
  /** True while the viewer wants playback (it may wait for the build). */
  let playing = false;
  let ended = false;
  let sources = [];
  let shown = null;
  let dragging = false;

  const clock = (seconds) => {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  };
  const position = () => (running ? anchor + Math.max(0, context.currentTime - anchorAt) : anchor);
  /** The section playing at video second `t`. */
  const sectionAt = (t) =>
    Math.max(
      0,
      video.chapters.findLastIndex((c) => c.start <= t),
    );
  /** Where the loaded sections from `index` on end. */
  function playableFrom(index) {
    while (video.loaded[index]) index++;
    return video.chapters[index]?.start ?? video.duration;
  }

  function silence() {
    for (const source of sources) source.stop();
    sources = [];
    running = false;
    through = -1;
  }

  /** Plays from `anchor`: its section and the loaded ones after it. */
  function schedule() {
    silence();
    const index = sectionAt(anchor);
    if (!playing || !video.loaded[index] || anchor >= playableFrom(index)) return;
    anchorAt = context.currentTime + LEAD;
    running = true;
    for (let i = index; video.loaded[i]; i++) queue(i);
  }

  /** Schedules loaded section `index` at its chapter's start. */
  function queue(index) {
    const audio = video.loaded[index].audio;
    const start = video.chapters[index].start;
    through = index;
    if (start + audio.duration <= anchor) return;
    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(gain);
    source.start(anchorAt + Math.max(0, start - anchor), Math.max(0, anchor - start));
    sources.push(source);
  }

  function play() {
    if (!video) return;
    if (ended) anchor = 0;
    ended = false;
    playing = true;
    schedule();
  }

  function pause() {
    anchor = position();
    playing = false;
    silence();
  }

  /** Seeks to video second `seconds`; the server builds that section next. */
  function seekTo(seconds) {
    anchor = Math.min(Math.max(seconds, 0), video.duration);
    ended = false;
    fetch(`/watch/${video.slug}/seek?t=${anchor}`, { method: "POST" });
    schedule();
  }

  function tick() {
    requestAnimationFrame(tick);
    if (!video) return;
    let now = position();
    if (running && now >= playableFrom(sectionAt(anchor))) {
      anchor = playableFrom(sectionAt(anchor));
      silence();
      now = anchor;
    }
    const last = video.chapters.length - 1;
    if (playing && !running && last >= 0 && video.loaded[last] && anchor >= video.duration) {
      playing = false;
      ended = true;
    }
    draw(now);
    seek.max = String(video.duration);
    if (!dragging) seek.value = String(now);
    seek.style.background = bar(now);
    time.textContent = `${clock(now)} / ${clock(video.duration)}`;
    main.dataset.playback = ended
      ? "ended"
      : !playing
        ? "paused"
        : running && context.state === "running"
          ? "playing"
          : "waiting";
  }

  /** The seek bar: played, then the ready ranges lighter than the rest. */
  function bar(now) {
    const share = (seconds) => `${video.duration ? (100 * seconds) / video.duration : 0}%`;
    const rest = "#ffffff26";
    const stops = video.ready.flatMap(([from, to]) => [
      `${rest} ${share(from)}`,
      `#ffffff70 ${share(from)} ${share(to)}`,
      `${rest} ${share(to)}`,
    ]);
    return (
      `linear-gradient(to right, #fff ${share(now)}, transparent ${share(now)}), ` +
      `linear-gradient(to right, ${[`${rest} 0%`, ...stops, `${rest} 100%`].join(", ")})`
    );
  }

  /** Shows the Lottie frame of video second `now`, or nothing while its section is
   * not built. */
  function draw(now) {
    const index = sectionAt(now);
    const section = video.loaded[index];
    const element = section?.element ?? null;
    if (element !== shown) {
      for (const child of stage.children) child.hidden = child !== element;
      shown = element;
    }
    if (!section) return;
    const frame = (now - video.chapters[index].start) * section.fps;
    const last = section.animation.totalFrames - 1;
    section.animation.goToAndStop(Math.min(Math.max(frame, 0), last), true);
  }

  /** The chapters below the player and their ticks on the seek bar. */
  function showChapters() {
    const items = video.chapters.map((chapter) => {
      const button = document.createElement("button");
      button.classList.toggle("pending", !chapter.ready);
      const at = document.createElement("span");
      at.className = "at";
      at.textContent = clock(chapter.start);
      button.append(at, chapter.title);
      button.addEventListener("click", () => {
        seekTo(chapter.start);
        if (!playing) play();
      });
      const item = document.createElement("li");
      item.append(button);
      return item;
    });
    chapterList.replaceChildren(...items);
    const marks = video.chapters.slice(1).map((chapter) => {
      const mark = document.createElement("span");
      mark.style.left = `${(100 * chapter.start) / video.duration}%`;
      return mark;
    });
    ticks.replaceChildren(...marks);
  }

  /** The samples of one of the build's WAV files (16-bit mono PCM, 44-byte header). */
  function decode(bytes) {
    const view = new DataView(bytes);
    const count = Math.max(1, (bytes.byteLength - 44) >> 1);
    const audio = context.createBuffer(1, count, view.getUint32(24, true));
    const channel = audio.getChannelData(0);
    for (let n = 0; 46 + 2 * n <= bytes.byteLength; n++) channel[n] = view.getInt16(44 + 2 * n, true) / 32768;
    return audio;
  }

  /** Loads built section `index`, then plays it if playback waits for it. */
  async function load(current, index) {
    const name = `/files/${current.slug}/watch/${String(index).padStart(4, "0")}`;
    const [wav, json] = await Promise.all([fetch(`${name}.wav`), fetch(`${name}.json`)]);
    if (!wav.ok || !json.ok) throw new Error(`section ${index}: HTTP ${wav.status} ${json.status}`);
    const audio = decode(await wav.arrayBuffer());
    const data = await json.json();
    if (current !== video) return;
    const element = document.createElement("div");
    element.hidden = true;
    element.dataset.index = String(index);
    stage.append(element);
    const animation = lottie.loadAnimation({
      container: element,
      renderer: "svg",
      loop: false,
      autoplay: false,
      animationData: data,
      rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
    });
    current.loaded[index] = { audio, animation, fps: data.fr, element };
    if (running && index === through + 1) {
      for (let i = index; video.loaded[i]; i++) queue(i);
    } else if (playing && !running) schedule();
  }

  /** Takes the server's new timeline, keeping the clock in the section it plays. */
  function retime(chapters) {
    const now = position();
    const index = video.chapters.length ? sectionAt(now) : 0;
    const offset = now - (video.chapters[index]?.start ?? 0);
    video.chapters = chapters;
    anchor = (chapters[index]?.start ?? 0) + offset;
    if (running) schedule();
  }

  /** Follows the build: the timeline, the status line and errors; loads each section
   * once it is built. */
  async function follow(current) {
    const started = await fetch(`/watch/${current.slug}`, { method: "POST" });
    if (!started.ok) throw new Error(await started.text());
    while (current === video) {
      const response = await fetch(`/progress/${current.slug}`);
      if (!response.ok) throw new Error(await response.text());
      const progress = await response.json();
      if (current !== video) return;
      const chapters = progress.chapters || [];
      current.duration = progress.duration || 0;
      current.ready = progress.ready || [];
      if (JSON.stringify(chapters) !== JSON.stringify(current.chapters)) {
        const moved = chapters.some((c, i) => c.start !== current.chapters[i]?.start);
        if (moved) retime(chapters);
        else current.chapters = chapters;
        showChapters();
      }
      chapters.forEach((chapter, index) => {
        if (!chapter.ready || current.requested[index]) return;
        current.requested[index] = true;
        load(current, index).catch(failed(current));
      });
      if (playing && !running) schedule();
      statusbar.textContent = progress.status || "";
      statusbar.hidden = !progress.status;
      if (progress.error) fail("The video could not be built.", progress.error);
      main.dataset.build = progress.error ? "failed" : progress.building ? "running" : "done";
      if (!progress.building) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  function fail(message, detail) {
    const text = document.createElement("p");
    text.textContent = message;
    alert.replaceChildren(text);
    if (detail) {
      const log = document.createElement("pre");
      log.textContent = detail;
      alert.append(log);
    }
    alert.hidden = false;
  }

  const failed = (current) => (error) => current === video && fail(`The video could not load: ${error}`);

  const loudness = () => {
    if (gain) gain.gain.value = mute.ariaPressed === "true" ? 0 : Number(volume.value);
  };

  function choose(button) {
    // Inside the click: Safari starts sound only in a context a click started.
    if (!context) {
      context = new AudioContext();
      gain = context.createGain();
      gain.connect(context.destination);
      loudness();
    }
    context.resume();
    const unlock = context.createBufferSource();
    unlock.buffer = context.createBuffer(1, 1, context.sampleRate);
    unlock.connect(gain);
    unlock.start();

    silence();
    video?.loaded.forEach((section) => section?.animation.destroy());
    stage.replaceChildren();
    chapterList.replaceChildren();
    ticks.replaceChildren();
    shown = null;
    anchor = 0;
    ended = false;
    playing = true;
    const current = {
      slug: button.dataset.slug,
      chapters: [],
      duration: 0,
      ready: [],
      loaded: [],
      requested: [],
    };
    video = current;
    for (const other of document.querySelectorAll("nav button")) other.classList.toggle("on", other === button);
    playButton.disabled = seek.disabled = false;
    alert.hidden = true;
    main.dataset.build = "running";
    follow(current).catch(failed(current));
  }

  for (const button of document.querySelectorAll("nav button")) button.addEventListener("click", () => choose(button));
  const toggle = () => {
    context?.resume();
    playing ? pause() : play();
  };
  playButton.addEventListener("click", toggle);
  stage.addEventListener("click", toggle);
  seek.addEventListener("pointerdown", () => (dragging = true));
  window.addEventListener("pointerup", () => (dragging = false));
  seek.addEventListener("change", () => video && seekTo(Number(seek.value)));
  mute.addEventListener("click", () => {
    mute.ariaPressed = mute.ariaPressed === "true" ? "false" : "true";
    loudness();
  });
  volume.addEventListener("input", () => {
    mute.ariaPressed = "false";
    loudness();
  });
  box
    .querySelector(".fullscreen")
    .addEventListener("click", () =>
      document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen(),
    );
  requestAnimationFrame(tick);
})();
