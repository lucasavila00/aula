// The text of a time in a video, on the pages and in the card of a chat.

/** A second as m:ss. */
export const clockOf = (seconds: number | null | undefined): string => {
  if (seconds == null) return "";
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};
