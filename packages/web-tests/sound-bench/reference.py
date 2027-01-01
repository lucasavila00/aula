# The reference of the sound bench: a native sound with a mark, and the time when a person hears it.
#
#   python3 reference.py <sink> <seconds> <hertz of the mark> <samples from a mark to the next one>
#
# The first mark comes at second 3: a recorder that starts at the same time has each mark.
#
# It prints one line: a list of [second of the sound, time of the computer when the second 0 is heard], from the delay that the
# sound server tells. The server can tell a wrong delay in the first ten seconds.
import ctypes as C
import math
import struct
import sys
import time

sink, seconds, hertz, every = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
pulse = C.CDLL("libpulse-simple.so.0")


class Spec(C.Structure):
    _fields_ = [("format", C.c_int), ("rate", C.c_uint32), ("channels", C.c_uint8)]


class Attributes(C.Structure):
    _fields_ = [(name, C.c_uint32) for name in ("max", "target", "prebuf", "min", "fragment")]


pulse.pa_simple_new.restype = C.c_void_p
pulse.pa_simple_get_latency.restype = C.c_uint64
pulse.pa_simple_get_latency.argtypes = [C.c_void_p, C.c_void_p]
pulse.pa_simple_write.argtypes = [C.c_void_p, C.c_char_p, C.c_size_t, C.c_void_p]
error = C.c_int(0)
ANY = 0xFFFFFFFF
FLOAT = 5
stream = pulse.pa_simple_new(
    None, b"aula-reference", 1, sink.encode(), b"reference", C.byref(Spec(FLOAT, 48000, 1)), None,
    C.byref(Attributes(ANY, 4 * 9600, ANY, 4 * 960, ANY)), C.byref(error),
)
if not stream:
    sys.exit("the sound server gives no stream")
BLOCK = 960
mark = [0.3 * math.sin(2 * math.pi * hertz * i / 48000) for i in range(2400)]
starts = []
done = 0
while done < seconds * 48000:
    block = [mark[at] if done >= 3 * 48000 and (at := (done + i) % every) < 2400 else 0.0 for i in range(BLOCK)]
    pulse.pa_simple_write(stream, struct.pack("<%df" % BLOCK, *block), 4 * BLOCK, C.byref(error))
    done += BLOCK
    delay = pulse.pa_simple_get_latency(stream, C.byref(error)) / 1e6
    starts.append("[%.3f,%.6f]" % (done / 48000, time.time() + delay - done / 48000))
print("[" + ",".join(starts) + "]")
