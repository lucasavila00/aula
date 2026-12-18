// The names of the numbers of a scene file that the tests read (#1650), like `SLOT` of
// `aula-engine`: the flags of a layer and the kinds of its segments.

/** The flags of a layer (`CHROME`, `PICTURE`, `NOTICE`) and of a `RAW` segment (`FILL`, `STROKE`). */
export const LAYER = { CHROME: 1, PICTURE: 2, FILL: 4, STROKE: 8, NOTICE: 16 } as const;

/** The kinds of the segments of a layer. */
export const KIND = { HOLD: 0, TRANSFORM: 1, MORPH: 2, RAW: 3, PARTIAL: 4, BORDER_FILL: 5, ALONG: 6 } as const;
