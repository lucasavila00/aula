// The one icon of aula-ui (#2285). Each name maps to a Phosphor icon, or to a hand-written
// React SVG when Phosphor has no good icon. `aula` is aula's mark. Every icon is an inline
// `<svg>`: no image, no sprite and no network request. A name that is not in the list is a
// type error. `iconHtml` gives the same SVG as a string, for HTML markup that is not React.

import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ClosedCaptioningIcon,
  CodeIcon,
  CornersOutIcon,
  CubeIcon,
  DotsThreeIcon,
  FolderIcon,
  GearIcon,
  GitCommitIcon,
  HouseIcon,
  PauseIcon,
  PencilSimpleIcon,
  PlayIcon,
  RocketLaunchIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  SquaresFourIcon,
  TagIcon,
  VideoIcon,
  XIcon,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** The names of the icons. A new icon is one more name and one more entry of `ICONS`. */
export const ICON_NAMES = [
  "aula",
  "back10",
  "build",
  "captions",
  "caret-down",
  "caret-left",
  "caret-right",
  "close",
  "code",
  "commit",
  "deploy",
  "dots",
  "draft",
  "forward10",
  "fullscreen",
  "gear",
  "home",
  "pause",
  "play",
  "project",
  "projects",
  "speaker",
  "speaker-slash",
  "version",
  "video",
] as const;

/** A name of `ICON_NAMES`. Any other string is a type error. */
export type IconName = (typeof ICON_NAMES)[number];

/** The default box of an icon, in CSS pixels. */
const SIZE = 16;

/** The props of a glyph: the class of the `<svg>`. */
interface GlyphProps {
  readonly className: string;
}

/** A Phosphor icon at the one size and the one weight, in the colour of the text. */
function phosphor(Glyph: PhosphorIcon): (props: GlyphProps) => ReactNode {
  return function PhosphorGlyph({ className }: GlyphProps) {
    return <Glyph aria-hidden="true" className={className} color="currentColor" size={SIZE} weight="regular" />;
  };
}

/** A hand-written SVG on the same 16 px box, in the colour of the text. */
function Drawn({
  className,
  viewBox,
  children,
}: GlyphProps & { readonly viewBox: string; readonly children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="currentColor"
      focusable="false"
      height={SIZE}
      viewBox={viewBox}
      width={SIZE}
    >
      {children}
    </svg>
  );
}

/** aula's mark: the bowl with a play triangle, and the stem with a foot. One copy of `mark.svg`
 * of aula-engine. `mark.svg` stays the source of the favicon. */
function AulaMark({ className }: GlyphProps) {
  return (
    <Drawn className={className} viewBox="0 0 32 32">
      <path fillRule="evenodd" d="M3 18a9.6 9.6 0 1 0 19.2 0a9.6 9.6 0 1 0 -19.2 0Z M9.3 13.2L17.3 18L9.3 22.8Z" />
      <path
        d="M22.4 10.7V23.2C22.4 25.6 23.8 27 26.6 27"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
    </Drawn>
  );
}

/** Skip back 10 seconds. Phosphor has no icon with the number 10. */
function Back10({ className }: GlyphProps) {
  return (
    <Drawn className={className} viewBox="0 0 24 24">
      <path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="sans-serif"
        fontSize="7"
        fontWeight="600"
      >
        10
      </text>
    </Drawn>
  );
}

/** Skip forward 10 seconds. Phosphor has no icon with the number 10. */
function Forward10({ className }: GlyphProps) {
  return (
    <Drawn className={className} viewBox="0 0 24 24">
      <path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="sans-serif"
        fontSize="7"
        fontWeight="600"
      >
        10
      </text>
    </Drawn>
  );
}

/** The glyph of each name. */
const ICONS: { readonly [Name in IconName]: (props: GlyphProps) => ReactNode } = {
  aula: AulaMark,
  back10: Back10,
  build: phosphor(CubeIcon),
  captions: phosphor(ClosedCaptioningIcon),
  "caret-down": phosphor(CaretDownIcon),
  "caret-left": phosphor(CaretLeftIcon),
  "caret-right": phosphor(CaretRightIcon),
  close: phosphor(XIcon),
  code: phosphor(CodeIcon),
  commit: phosphor(GitCommitIcon),
  deploy: phosphor(RocketLaunchIcon),
  dots: phosphor(DotsThreeIcon),
  draft: phosphor(PencilSimpleIcon),
  forward10: Forward10,
  fullscreen: phosphor(CornersOutIcon),
  gear: phosphor(GearIcon),
  home: phosphor(HouseIcon),
  pause: phosphor(PauseIcon),
  play: phosphor(PlayIcon),
  project: phosphor(FolderIcon),
  projects: phosphor(SquaresFourIcon),
  speaker: phosphor(SpeakerHighIcon),
  "speaker-slash": phosphor(SpeakerSlashIcon),
  version: phosphor(TagIcon),
  video: phosphor(VideoIcon),
};

/** The icon of `name`, as an inline `<svg>`. */
export function Icon({ name, className }: { readonly name: IconName; readonly className?: string | null | undefined }) {
  const Glyph = ICONS[name];
  const classes = className == null || className === "" ? "flex-none" : `flex-none ${className}`;
  return <Glyph className={classes} />;
}

/** The same SVG as `Icon`, as a string, for HTML markup that is not React. */
export function iconHtml(name: IconName, className: string): string {
  return renderToStaticMarkup(<Icon name={name} className={className} />);
}
