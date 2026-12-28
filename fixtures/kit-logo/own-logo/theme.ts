import type { m } from "@beff/aula";
import { makeCard } from "../../shared/logo-kit/card.ts";
import logo from "./brand/logo.svg";

// The project replaces the logo of the kit with its own file, imported in this file. The other
// fields of the theme come from the playlist.
export default { picture: { card: makeCard({ logo }) } } satisfies m.ThemePart;
