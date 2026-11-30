"""Elapsed time and time left, for the narration progress lines."""

import time


def clock(seconds):
    """``m:ss``, or ``h:mm:ss`` from one hour."""
    minutes, seconds = divmod(round(seconds), 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours}:{minutes:02d}:{seconds:02d}" if hours else f"{minutes}:{seconds:02d}"


class Progress:
    """Elapsed time and an estimate of the time left for ``total`` units of work.

    The estimate assumes the remaining work goes at the rate of the work done so far."""

    def __init__(self, total, now=time.monotonic):
        self.total, self.done, self.now = total, 0, now
        self.started = now()

    def advance(self, amount):
        self.done += amount

    def line(self, text):
        elapsed = self.now() - self.started
        if self.done >= self.total:
            left = "0:00"
        elif self.done:
            left = clock(elapsed / self.done * (self.total - self.done))
        else:
            left = "?"
        return f"[{clock(elapsed)} elapsed, {left} left] {text}"
