// The times of the example of this video.

/** The sentence of the example, and its speech by the English voice of aula, measured: its length in seconds, the start
 * of each word as a share of it, and the sounds of "The" and of "Moon" with their lengths in frames of 12.5 ms. The
 * frames of "The" are the time from the start of the sentence to the start of "Moon". */
export const EXAMPLE = {
  text: "The Moon goes around the Earth.",
  seconds: 1.69,
  starts: [0, 0.089, 0.274, 0.481, 0.682, 0.8],
  the: { signs: ["ð", "ə"], frames: [3, 9] },
  moon: { signs: ["m", "uː", "n"], frames: [5, 12, 7] },
} as const;

/** The start of each word of the sentence after the example, which has no words on the screen. */
export const NEXT_STARTS = [0, 0.11, 0.3, 0.52, 0.66, 0.83];
