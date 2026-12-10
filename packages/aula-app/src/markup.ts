// The page's markup, the same in `aula web` and on a site (#1039). `main` has the player, then the
// side column (#1202): the title block of the chosen video, the errors, the tab list (Chapters,
// Transcript, Videos) and the panel of each tab. The Transcript panel has the caption blocks of
// every chapter as text (grey, with no times, until the chapter is drawn), under the heading of
// each chapter; the Videos panel has the title of the site as its heading. app.css lays them out
// for each width.
//
// The player is the banner of a picked voice that is not the voice that the video recommends
// (#1038), then the picture with the controls over it: the stage (with the loading indicator,
// which is empty when nothing loads, with the "Cancel" of the load of a voice and the toast), the
// center buttons of touch, the control bar (the seek bar with its ready parts, the part that is
// being made and the label of a place, then a row of buttons)
// with the settings menu and its panels (#987; the Advanced panel has the rows that most viewers do
// not use, #1245; the Pauses and the Music panels have number fields,
// #1115), the dialog of the voices that the Narrator row
// opens, the player's own context menu and the Info dialog that it and the last row of the settings
// menu open (the versions of aula and aula-voice, and the commit: #1203), and the "Next" button at
// the end of a video. The row of buttons ends with the aula link (#1253), before full screen, and
// the Info dialog starts with a "Made with aula" line with the same link.

/** Where the aula link of the bar and of the Info dialog goes: the repository, for now. */
export const AULA_URL = "https://github.com/lucasavila00/aula";
/** The name and the tooltip of the aula link of the bar. */
export const AULA_LINK_NAME = "Made with aula. How to make a video like this (GitHub, opens in a new tab)";

export const MARKUP = `
    <main data-build="idle" data-playback="idle">
      <div class="player" data-controls="shown" data-input="mouse">
        <div class="recommend" role="status" hidden>
          <p class="recommend-text"></p>
          <button type="button" class="recommend-use"></button>
          <button type="button" class="recommend-keep"></button>
        </div>
        <div class="stage">
          <p class="hint">Choose a video.</p>
          <p class="caption" data-size="medium" data-position="bottom" data-colors="white-on-dark" hidden aria-live="polite"></p>
          <div class="waits">
            <p class="busy" role="status" aria-live="polite"></p>
            <button class="voice-cancel" hidden>Cancel</button>
            <p class="voice-toast" role="alert"></p>
          </div>
        </div>
        <div class="center">
          <button class="back10" aria-label="Back 10 seconds" disabled>
            <svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" /><text x="12" y="16.5" text-anchor="middle">10</text></svg>
          </button>
          <button class="center-play" aria-label="Play" disabled>
            <svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
            <svg class="icon-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
          </button>
          <button class="forward10" aria-label="Forward 10 seconds" disabled>
            <svg viewBox="0 0 24 24"><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z" /><text x="12" y="16.5" text-anchor="middle">10</text></svg>
          </button>
        </div>
        <div class="controls">
          <span class="track">
            <input class="seek" type="range" aria-label="Seek" min="0" max="0" step="any" value="0" disabled />
            <span class="bar" aria-hidden="true"><span class="ready"></span><span class="making"></span><span class="played"></span><span class="ticks"></span></span>
            <span class="head" aria-hidden="true"></span>
            <span class="tip" aria-hidden="true" hidden></span>
          </span>
          <div class="buttons">
            <button class="play" aria-label="Play" disabled>
              <svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
              <svg class="icon-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            </button>
            <button class="mute" aria-label="Mute" aria-pressed="false">
              <svg viewBox="0 0 24 24">
                <path d="M4 9v6h4l5 5V4L8 9z" />
                <path class="waves" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" />
                <path class="cross" d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
            <input class="volume" type="range" aria-label="Volume" min="0" max="1" step="0.05" value="1" />
            <span class="time">0:00 / 0:00</span>
            <button class="captions" aria-label="Captions" aria-pressed="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="2" />
                <path d="M7 10h4M13 10h4M7 14h10" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
            <button class="settings-button" aria-label="Settings" aria-haspopup="menu" aria-expanded="false" aria-controls="settings-menu">
              <svg viewBox="0 0 24 24">
                <path d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" />
              </svg>
            </button>
            <div class="settings-menu" id="settings-menu" role="menu" aria-label="Settings">
              <div class="panel" data-panel="main">
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="captions" data-item="captions">
                  <span class="name">Captions</span><span class="value">Auto · On · Medium</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="dialog" tabindex="-1" data-open="narrator" data-item="narrator" hidden>
                  <span class="name">Narrator</span><span class="value"></span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="speed" data-item="speed">
                  <span class="name">Speed</span><span class="value">Auto · 1×</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="advanced" data-item="advanced">
                  <span class="name">Advanced</span><span class="value"></span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="dialog" tabindex="-1" data-item="info">
                  <span class="name">Info</span>
                </button>
              </div>
              <div class="panel" data-panel="advanced" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:advanced" aria-label="Back: Advanced"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Advanced</button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="words" data-item="words">
                  <span class="name">Spoken word</span><span class="value">Auto · Off</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="position" data-item="position">
                  <span class="name">Caption position</span><span class="value">Auto · Bottom</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="colors" data-item="colors">
                  <span class="name">Caption colours</span><span class="value">Auto · White on dark</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="pauses" data-item="pauses">
                  <span class="name">Pauses</span><span class="value">Auto · 2 s · 1 s</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="mix" data-item="mix">
                  <span class="name">Music</span><span class="value">Auto · Level -12.6 dB</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <button type="button" role="menuitem" aria-haspopup="menu" tabindex="-1" data-open="mode" data-item="mode">
                  <span class="name">Appearance</span><span class="value">Auto · Light</span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </div>
              <div class="panel" data-panel="mode" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:mode" aria-label="Back: Appearance"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Appearance</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:mode">Use the browser's mode (Light)</button>
                <div role="group" aria-label="Appearance">
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="mode:light">Light</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="mode:dark">Dark</button>
                </div>
              </div>
              <div class="panel" data-panel="captions" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:captions" aria-label="Back: Captions"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Captions</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:captions">Use the video's value (On · Medium)</button>
                <div role="group" aria-label="Show">
                  <span class="settings-group" aria-hidden="true">Show</span>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="show:off">Off</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="show:on">On</button>
                </div>
                <div role="group" aria-label="Size">
                  <span class="settings-group" aria-hidden="true">Size</span>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="size:small">Small</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="size:medium">Medium</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="size:large">Large</button>
                </div>
              </div>
              <div class="panel" data-panel="position" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:position" aria-label="Back: Caption position"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Caption position</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:position">Use the video's value (Bottom)</button>
                <div role="group" aria-label="Caption position">
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="position:bottom">Bottom</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="position:top">Top</button>
                </div>
              </div>
              <div class="panel" data-panel="colors" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:colors" aria-label="Back: Caption colours"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Caption colours</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:colors">Use the video's value (White on dark)</button>
                <div role="group" aria-label="Caption colours">
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="colors:white-on-dark">White on dark</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="colors:yellow-on-dark">Yellow on dark</button>
                </div>
              </div>
              <div class="panel" data-panel="words" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:words" aria-label="Back: Spoken word"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Spoken word</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:words">Use the video's value (Off)</button>
                <div role="group" aria-label="Spoken word">
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="words:off">Off</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="words:on">On</button>
                </div>
              </div>
              <div class="panel" data-panel="speed" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:speed" aria-label="Back: Speed"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Speed</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:speed">Use the video's value (1×)</button>
                <div role="group" aria-label="Speed">
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="true" data-item="speed:1">1×</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="speed:1.25">1.25×</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="speed:1.5">1.5×</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="speed:1.75">1.75×</button>
                  <button type="button" role="menuitemradio" tabindex="-1" aria-checked="false" data-item="speed:2">2×</button>
                </div>
              </div>
              <div class="panel" data-panel="pauses" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:pauses" aria-label="Back: Pauses"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Pauses</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:pauses">Use the video's value (2 s · 1 s)</button>
                <div role="group" aria-label="Pauses">
                  <label class="field"><span class="name">Between paragraphs (s)</span><input type="number" tabindex="-1" data-item="pause:paragraph" min="0" step="0.1" /></label>
                  <label class="field"><span class="name">Between sentences (s)</span><input type="number" tabindex="-1" data-item="pause:sentence" min="0" step="0.1" /></label>
                </div>
              </div>
              <div class="panel" data-panel="mix" hidden>
                <button type="button" role="menuitem" tabindex="-1" class="back" data-item="back:mix" aria-label="Back: Music"><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Music</button>
                <button type="button" role="menuitem" tabindex="-1" data-item="reset:mix">Use the video's value (Level -12.6 dB)</button>
                <div role="group" aria-label="Level">
                  <label class="field"><span class="name">Level (dB)</span><input type="number" tabindex="-1" data-item="mix:level" step="0.1" /></label>
                </div>
                <div role="group" aria-label="Duck under speech">
                  <span class="settings-group" aria-hidden="true">Duck under speech</span>
                  <label class="field"><span class="name">Pulse (dB)</span><input type="number" tabindex="-1" data-item="mix:pulse" step="0.1" /></label>
                  <label class="field"><span class="name">Piano (dB)</span><input type="number" tabindex="-1" data-item="mix:piano" step="0.1" /></label>
                  <label class="field"><span class="name">Pad (dB)</span><input type="number" tabindex="-1" data-item="mix:pad" step="0.1" /></label>
                  <label class="field"><span class="name">Bass (dB)</span><input type="number" tabindex="-1" data-item="mix:bass" step="0.1" /></label>
                  <label class="field"><span class="name">Title card (dB)</span><input type="number" tabindex="-1" data-item="mix:card" step="0.1" /></label>
                </div>
                <div role="group" aria-label="Duck times">
                  <span class="settings-group" aria-hidden="true">Duck times</span>
                  <label class="field"><span class="name">Hold (s)</span><input type="number" tabindex="-1" data-item="mix:hold" min="0" step="0.1" /></label>
                  <label class="field"><span class="name">Lead (s)</span><input type="number" tabindex="-1" data-item="mix:lead" min="0" step="0.1" /></label>
                  <label class="field"><span class="name">Release delay (s)</span><input type="number" tabindex="-1" data-item="mix:delay" min="0" step="0.1" /></label>
                  <label class="field"><span class="name">Release (s)</span><input type="number" tabindex="-1" data-item="mix:release" min="0" step="0.1" /></label>
                </div>
              </div>
            </div>
            <a class="aula-link" href="${AULA_URL}" target="_blank" rel="noopener noreferrer" aria-label="${AULA_LINK_NAME}" title="${AULA_LINK_NAME}">
              <span>aula</span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
                <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                <circle cx="12" cy="16.75" r="1.25" />
              </svg>
            </a>
            <button class="fullscreen" aria-label="Full screen">
              <svg viewBox="0 0 24 24">
                <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            </button>
          </div>
        </div>
        <dialog class="voices" aria-labelledby="voices-title">
          <div class="voices-head">
            <h2 id="voices-title">Narrator</h2>
            <button type="button" class="voices-close" aria-label="Close">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <div class="voices-list"></div>
        </dialog>
        <div class="context-menu" role="menu" aria-label="Player" hidden>
          <button type="button" role="menuitem" aria-haspopup="dialog">Info</button>
        </div>
        <dialog class="info" aria-labelledby="info-title">
          <div class="info-head">
            <h2 id="info-title">Info</h2>
            <button type="button" class="info-close" aria-label="Close">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <p class="made-with">Made with aula. <a href="${AULA_URL}" target="_blank" rel="noopener noreferrer">How to make a video like this</a></p>
          <p class="build-tag"></p>
        </dialog>
        <button class="next" hidden></button>
      </div>
      <aside class="side">
        <div class="title-block">
          <button type="button" class="series" data-tab="videos" aria-expanded="false" aria-controls="panel-videos" hidden>
            <span class="video-meta"></span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
          </button>
          <h1 class="video-title"></h1>
        </div>
        <div class="error" role="alert" hidden></div>
        <div class="tabs" role="tablist" aria-label="Lists">
          <button type="button" role="tab" id="tab-chapters" data-tab="chapters" aria-controls="panel-chapters" aria-selected="true" tabindex="0">Chapters</button>
          <button type="button" role="tab" id="tab-transcript" data-tab="transcript" aria-controls="panel-transcript" aria-selected="false" tabindex="-1">Transcript</button>
        </div>
        <div class="panel" role="tabpanel" id="panel-chapters" aria-labelledby="tab-chapters" tabindex="0">
          <ol class="chapters" aria-label="Chapters"></ol>
        </div>
        <div class="panel transcript" role="tabpanel" id="panel-transcript" aria-labelledby="tab-transcript" tabindex="0" hidden></div>
        <div class="panel" role="region" id="panel-videos" aria-label="Videos" tabindex="0" hidden>
          <nav aria-labelledby="site-title">
            <h2 class="site-title" id="site-title"></h2>
            <p class="loading muted" role="status" aria-live="polite" hidden>Loading videos…</p>
            <p class="empty muted" hidden>No videos yet.</p>
            <ol aria-label="Videos"></ol>
          </nav>
        </div>
      </aside>
    </main>
`;
