import { m } from "@beff/aula";

/** The bank: a square with the colour `color`. */
export const bank = (color: m.Color) => m.Square({ sideLength: 2.5, color }).setFill(color, { opacity: 0.4 });
