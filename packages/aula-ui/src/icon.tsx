// The one icon of aula-ui (#2285), in React: an inline `<svg>`, with no image, no sprite and no network request. The
// shapes are in icon-html.ts, which gives the same icon for HTML markup that is not React.

import { ICON_SIZE, iconClass, type IconName, ICONS } from "./icon-html.ts";

/** The icon of `name`, as an inline `<svg>`. */
export function Icon({ name, className }: { readonly name: IconName; readonly className?: string | null | undefined }) {
  const { box, shapes } = ICONS[name];
  return (
    <svg
      aria-hidden="true"
      className={iconClass(className)}
      fill="currentColor"
      focusable="false"
      height={ICON_SIZE}
      viewBox={`0 0 ${String(box)} ${String(box)}`}
      width={ICON_SIZE}
      // The shapes are constants of icon-html.ts.
      // oxlint-disable-next-line react/no-danger -- constants of this package, not data
      dangerouslySetInnerHTML={{ __html: shapes }}
    />
  );
}
