/** The classes of the `<body>` of a page with Kumo (ADR 37). The `@theme` of app.css binds Kumo's
 * core tokens to aula's colours only for the utility classes. Kumo's own stylesheet also sets
 * them on `:root` in `@layer base`, and some Kumo code reads them with `var()` (the primary and
 * the danger buttons, the table rows, the sidebar, the charts). These classes set them again in
 * `@layer utilities`, which wins, on the body, so Kumo's portals get them too.
 *
 * The last class makes the hover of an emphasis button darker, not lighter: Kumo's hover top
 * (its brand with 30% white) has white text at 3.31:1 on aula's accent, under WCAG AA. `!`: Kumo
 * sets the variable in the button's `style`. */
export const KUMO_BODY = [
  "[--color-kumo-brand:var(--aula-accent)]",
  "[--color-kumo-base:var(--aula-page-bg)]",
  "[--color-kumo-tint:var(--aula-page-hover)]",
  "[--color-kumo-line:var(--aula-page-line)]",
  "[--text-color-kumo-default:var(--aula-page-fg)]",
  "[--text-color-kumo-subtle:var(--aula-page-fg-2)]",
  "[--color-kumo-danger:var(--aula-error)]",
  "[&_[data-kumo-component$=Button]:hover]:[--kumo-button-emphasis-bg:var(--kumo-button-emphasis-ring)]!",
].join(" ");
