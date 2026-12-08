// The page's markup, the same in both builds. The sidebar has two parts: the videos (an ordered
// list, each one time), and "Your own video" (the files module's folder picker, the button that
// opens a project zip, and one short line). Then the player (with the "Next" button at the end of a video, and the loading indicator, which is empty
// when nothing loads, the settings button with the menu of the voice, and the load of a voice with
// its "Cancel"), the errors, the chapters and the build
// tag footer (aula and aula-voice versions; filled in by the app, outside the fullscreen player).

export const MARKUP = `
    <nav>
      <h1 id="videos-heading">Videos</h1>
      <p class="loading muted" role="status" aria-live="polite" hidden>Loading videos…</p>
      <p class="empty muted" hidden>No videos yet.</p>
      <ol aria-labelledby="videos-heading"></ol>
      <section class="own" aria-labelledby="own-heading">
        <h1 id="own-heading">Your own video</h1>
        <div class="zip px-2">
          <button class="open-zip text-[#0b57d0]">Open a .zip file</button>
          <input type="file" accept=".zip,application/zip" hidden />
        </div>
        <p class="note mx-5 mt-1 mb-3 text-sm text-[#6e6e73]">Make a .zip with <code>aula bundle</code>, or drop it on this page.</p>
      </section>
    </nav>
    <main data-build="idle" data-playback="idle">
      <div class="player">
        <div class="stage">
          <p class="hint">Choose a video.</p>
          <p class="caption" hidden aria-live="polite"></p>
          <p class="busy" role="status" aria-live="polite"></p>
        </div>
        <div class="controls">
          <button class="play" aria-label="Play" disabled>
            <svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
            <svg class="icon-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
          </button>
          <span class="track">
            <input class="seek" type="range" aria-label="Seek" min="0" max="0" step="any" value="0" disabled />
            <span class="bar" aria-hidden="true"><span class="played"></span></span>
            <span class="head" aria-hidden="true"></span>
            <span class="ticks"></span>
          </span>
          <span class="time">0:00 / 0:00</span>
          <button class="mute" aria-label="Mute" aria-pressed="false">
            <svg viewBox="0 0 24 24">
              <path d="M4 9v6h4l5 5V4L8 9z" />
              <path class="waves" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
          <button class="captions" aria-label="Captions" aria-pressed="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M7 10h4M13 10h4M7 14h10" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
          <input class="volume" type="range" aria-label="Volume" min="0" max="1" step="0.05" value="1" />
          <span class="settings">
            <button class="settings-button" aria-label="Settings" aria-haspopup="menu" aria-expanded="false" aria-controls="settings-menu" hidden>
              <svg viewBox="0 0 24 24">
                <path d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" />
              </svg>
            </button>
            <span class="settings-menu" id="settings-menu" role="menu" aria-label="Narrator" hidden></span>
          </span>
          <button class="fullscreen" aria-label="Full screen">
            <svg viewBox="0 0 24 24">
              <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </button>
        </div>
        <button class="next" hidden></button>
        <p class="voice-load" role="status" aria-live="polite" hidden>
          <span class="voice-load-text"></span>
          <button class="voice-cancel">Cancel</button>
        </p>
      </div>
      <div class="error" role="alert" hidden></div>
      <ol class="chapters" aria-label="Chapters"></ol>
      <footer class="build-tag"></footer>
    </main>
`;
