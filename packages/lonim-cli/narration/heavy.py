"""The host-wide heavy lock: one heavy job (a narration or frame renders) at a time.

The native tool `lonim-render` holds the same file for the Node CLI. When the CLI starts
this script, it already holds the lock and sets ``LONIM_JOB_HEAVY``; then ``job`` holds
nothing more, so a narration never waits for its own command.
"""

import fcntl
import os
import sys
from contextlib import contextmanager
from pathlib import Path

PATH = Path("~/.cache/lonim/heavy.lock").expanduser()
VARIABLE = "LONIM_JOB_HEAVY"


@contextmanager
def job(name="heavy"):
    """Hold the heavy lock for this process and its children, waiting while another
    process holds it."""
    if os.environ.get(VARIABLE):
        yield
        return
    PATH.parent.mkdir(parents=True, exist_ok=True)
    with PATH.open("a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"Waiting for lock 'heavy': {PATH}", file=sys.stderr, flush=True)
            fcntl.flock(handle, fcntl.LOCK_EX)
            print("Acquired lock 'heavy'", file=sys.stderr, flush=True)
        os.environ[VARIABLE] = str(os.getpid())
        try:
            yield
        finally:
            del os.environ[VARIABLE]
