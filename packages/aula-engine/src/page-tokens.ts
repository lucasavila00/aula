// The colours of the page in each mode (#1214, #1270): the one copy. The player's build puts
// `PAGE_STYLE` inline in the head before the splash's style (aula-player's vite.ts, from
// splash/markup.ts), so the splash paints with them before the app's stylesheet loads, and
// the one stylesheet does not declare them again. Each page of a site is the same app page (#1281). In
// this lowest package (all their users import it), so the engine's accent check
// (`PAGE_BACKGROUND` of theme.ts) and the splash read the same values.
//
// The page tokens (`--aula-page-*`), the default accent and error, the player box (`--aula-stage`),
// and the splash's own mark colour (`--splash-mark`, the ring's rest). The UI still sets `--aula-accent` of the video,
// which wins over this default. The text of the page and of the splash is `--aula-page-fg` and
// `--aula-page-fg-2` on `--aula-page-bg`: 4.5:1 or more in each mode (the splash's markup.test.ts
// of aula-player, and player-look.spec.ts of web-tests).
//
// The panels, the lists and the dialogs are on `--aula-page-bg`, and the page behind them is
// `--aula-page-canvas`: in each mode the canvas is darker than the panels. `--aula-page-elevated` is the
// frame of a dialog around its white box.

/** The player box: the default `theme.picture.background` (`m.theme` of `@beff/aula` reads it), the
 * same in each mode. The UI sets the background of the theme of the video (#1157), so the bars
 * around the picture have its colour. */
const STAGE = "#0F1318";

export const PAGE_TOKENS = {
  light: {
    "--aula-page-canvas": "#f2f2f7",
    "--aula-page-elevated": "#f8f8f8",
    "--aula-page-bg": "#ffffff",
    "--aula-page-fg": "#1d1d1f", // 16.8:1 on the page background
    "--aula-page-fg-2": "#5f6368", // 6.05:1: labels, numbers, build tag, the splash's rows
    "--aula-page-line": "#e5e5ea",
    "--aula-page-hover": "#f2f2f7",
    "--aula-accent": "#0b57d0", // 6.39:1; 5.3:1 on accent-soft
    "--aula-accent-fill": "#0b57d0", // white text on it 6.39:1: the primary button
    "--aula-error": "#b3261e",
    "--aula-warning": "#8a4b00", // 6.8:1; 5.98:1 on the tint of a badge
    "--aula-stage": STAGE,
    "--splash-mark": "#c7c7cc",
  },
  dark: {
    "--aula-page-canvas": "#08090b",
    "--aula-page-elevated": "#1a1d22",
    "--aula-page-bg": "#121417",
    "--aula-page-fg": "#e8eaed", // 15.3:1 on the page background
    "--aula-page-fg-2": "#9aa0a6", // 6.99:1: labels, numbers, build tag, the splash's rows
    "--aula-page-line": "#2a2e35",
    "--aula-page-hover": "#1e2228",
    "--aula-accent": "#8ab4f8", // 8.76:1; 7.1:1 on accent-soft
    "--aula-accent-fill": "#0b57d0", // the light accent: white text on the dark accent is 2.11:1
    "--aula-error": "#f2b8b5", // 10.8:1: #b3261e is 2.8:1 here
    "--aula-warning": "#ff8904", // 7.9:1
    "--aula-stage": STAGE,
    "--splash-mark": "#5f6368",
  },
} as const;

/** The declarations of `PAGE_TOKENS[mode]`, for one rule. */
const declarations = (mode: keyof typeof PAGE_TOKENS): string =>
  Object.entries(PAGE_TOKENS[mode])
    .map(([token, colour]) => `${token}:${colour}`)
    .join(";");

/** `PAGE_TOKENS[mode]` as the rules of `:root` (light) or of `:root[data-mode="dark"]`. */
const tokenRule = (mode: keyof typeof PAGE_TOKENS): string =>
  `:root${mode === "dark" ? '[data-mode="dark"]' : ""}{${declarations(mode)}}`;

/** The page tokens as CSS, for a `<style>` in the head (before the splash's, in the player). */
export const PAGE_STYLE = `${tokenRule("light")}\n${tokenRule("dark")}`;

/** The page tokens as CSS for a page with no mode switch (the homepage): the mode is the
 * one of the system (`prefers-color-scheme`), not `data-mode`. */
export const PAGE_STYLE_MEDIA = `:root{color-scheme:light dark;${declarations("light")}}\n@media (prefers-color-scheme:dark){:root{${declarations("dark")}}}`;
