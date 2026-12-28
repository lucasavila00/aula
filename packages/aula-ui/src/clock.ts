// The text of a time in a video: in the player, on the pages of aula-cloud and in the card of a chat.

/** `m:ss` of `seconds`. */
export function clockOf(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}
