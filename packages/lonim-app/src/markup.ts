// The page's markup, the same in both builds: the list of videos (with the files module's
// controls in `.workspace`), the player, the chapters, the status line and the settings.

export const MARKUP = `
    <nav>
      <h1>Lonim videos</h1>
      <button class="open-settings">Settings</button>
      <div class="workspace"></div>
      <p class="muted" hidden>No videos yet.</p>
      <ul></ul>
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
    <dialog class="settings">
      <form method="dialog">
        <h2>Settings</h2>
        <fieldset>
          <legend>Narrator</legend>
          <label><input type="radio" name="narrator" value="webgpu" /> WebGPU (Kokoro, in this browser)</label>
          <label><input type="radio" name="narrator" value="server" /> Server</label>
          <label class="url">Server URL <input type="url" name="url" placeholder="http://127.0.0.1:8080" /></label>
          <p class="muted current"></p>
        </fieldset>
        <menu>
          <button type="button" value="reset" class="reset">Reset to default</button>
          <button value="cancel" formnovalidate>Cancel</button>
          <button value="save" class="save">Save</button>
        </menu>
      </form>
    </dialog>
`;
