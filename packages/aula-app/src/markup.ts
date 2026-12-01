// The page's markup, the same in both builds. The sidebar has three parts: the videos (each one
// time; a files module's question about a link goes above them), "Your own video" (the files
// module's folder picker, the button that opens a project zip, and one short line), and the
// settings. Then the player, the chapters, the status line and the settings dialog.

export const MARKUP = `
    <nav>
      <div class="notice px-2"></div>
      <h1 id="videos-heading">Videos</h1>
      <p class="muted" hidden>No videos yet.</p>
      <ul aria-labelledby="videos-heading"></ul>
      <section class="own" aria-labelledby="own-heading">
        <h1 id="own-heading">Your own video</h1>
        <div class="workspace px-2"></div>
        <div class="zip px-2">
          <button class="open-zip text-[#0b57d0]">Open a .zip file</button>
          <input type="file" accept=".zip,application/zip" hidden />
        </div>
        <p class="note mx-5 mt-1 mb-3 text-sm text-[#6e6e73]">Make a .zip with <code>aula bundle</code>, or drop it on this page.</p>
      </section>
      <div class="settings-bar px-2 py-2">
        <button class="open-settings">Settings</button>
      </div>
    </nav>
    <main data-build="idle" data-playback="idle">
      <div class="player">
        <div class="stage"><p class="hint">Choose a video.</p></div>
        <div class="spinner" aria-hidden="true"></div>
        <div class="controls">
          <button class="play" aria-label="Play" disabled>
            <svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
            <svg class="icon-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
          </button>
          <span class="track">
            <input class="seek" type="range" aria-label="Seek" min="0" max="0" step="any" value="0" disabled />
            <span class="ticks"></span>
          </span>
          <span class="time">0:00 / 0:00</span>
          <button class="mute" aria-label="Mute" aria-pressed="false">
            <svg viewBox="0 0 24 24">
              <path d="M4 9v6h4l5 5V4L8 9z" />
              <path class="waves" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
          <input class="volume" type="range" aria-label="Volume" min="0" max="1" step="0.05" value="1" />
          <button class="fullscreen" aria-label="Full screen">
            <svg viewBox="0 0 24 24">
              <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
        </div>
      </div>
      <div class="error" role="alert" hidden></div>
      <ol class="chapters" aria-label="Chapters"></ol>
    </main>
    <div class="statusbar" hidden></div>
    <dialog class="settings m-auto min-w-[26rem] rounded-xl border border-[#e5e5ea] px-6 py-5">
      <form method="dialog">
        <h2 class="mb-4 text-lg font-semibold">Settings</h2>
        <fieldset class="grid gap-2">
          <legend class="mb-1 font-semibold">Narrator</legend>
          <label><input type="radio" name="narrator" value="webgpu" /> WebGPU (Kokoro, in this browser)</label>
          <label><input type="radio" name="narrator" value="server" /> Server</label>
          <label class="grid gap-1">Server URL
            <input type="url" name="url" placeholder="http://127.0.0.1:8080" class="rounded border border-[#c7c7cc] px-2 py-1" />
          </label>
          <p class="current text-sm text-[#6e6e73]"></p>
        </fieldset>
        <menu class="mt-4 flex justify-end gap-2">
          <button type="button" value="reset" class="reset mr-auto rounded px-3 py-1 hover:bg-[#f2f2f7]">Reset to default</button>
          <button value="cancel" formnovalidate class="rounded px-3 py-1 hover:bg-[#f2f2f7]">Cancel</button>
          <button value="save" class="save rounded bg-[#0b57d0] px-3 py-1 text-white">Save</button>
        </menu>
      </form>
    </dialog>
`;
