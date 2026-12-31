/** The classes of the `<body>` of a page with Kumo (ADR 37). The `@theme` of app.css binds Kumo's
 * core tokens to aula's colours only for the utility classes. Kumo's own stylesheet also sets
 * them on `:root` in `@layer base`, and some Kumo code reads them with `var()` (the primary and
 * the danger buttons, the table rows, the sidebar, the charts). These classes set them again in
 * `@layer utilities`, which wins, on the body, so Kumo's portals get them too.
 *
 * The last classes are of the emphasis buttons, which have white text. The fill of the primary
 * button is `--aula-accent-fill`, and that of the danger button is `--aula-error-fill`: each has a
 * contrast of 4.5:1 or more with white in both modes, for each theme of a video. The fill is flat: the top of Kumo's gradient (15% white) has less contrast.
 * The hover makes the button darker, not lighter (Kumo's hover top is 30% white). `!`: Kumo sets the
 * variables in the button's `style`. */
export const KUMO_BODY = [
  "[--color-kumo-brand:var(--aula-accent)]",
  "[--color-kumo-base:var(--aula-page-bg)]",
  "[--color-kumo-elevated:var(--aula-page-elevated)]",
  "[--color-kumo-tint:var(--aula-page-hover)]",
  "[--color-kumo-line:var(--aula-page-line)]",
  "[--color-kumo-control:var(--aula-page-bg)]",
  "[--text-color-kumo-default:var(--aula-page-fg)]",
  "[--text-color-kumo-subtle:var(--aula-page-fg-2)]",
  "[--color-kumo-danger:var(--aula-error)]",
  "[&_[data-kumo-component$=Button]]:[--color-kumo-brand:var(--aula-accent-fill)]",
  "[&_[data-kumo-component$=Button]]:[--color-kumo-danger:var(--aula-error-fill)]",
  "[&_[data-kumo-component$=Button]]:[--kumo-button-emphasis-gradient-start:var(--kumo-button-emphasis-gradient-end)]!",
  "[&_[data-kumo-component$=Button]:hover]:[--kumo-button-emphasis-bg:var(--kumo-button-emphasis-ring)]!",
].join(" ");
