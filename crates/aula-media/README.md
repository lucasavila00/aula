# aula-media

<!-- cargo-rdme start -->

What a file of a video is, from its bytes: a picture of `m.Image` (`probe_picture`) or a
clip of `embed` (`probe_clip`). Each reads only the header: its format, its size in pixels or its
length, and why aula cannot use it. `FileUse` has the extensions and the most bytes of each use of a file.

It is a separate crate because the CLI and the web app give the same bytes and get the same
answer: the length is the one in the header, so every command gets the same number. A
problem is a text that fits after the path of the file (`"a.png" is cut short: …`).
The WAV files that aula reads and writes itself are here too (`stem_samples`, `speech_samples`, `float_wav`).
Not here: decoding of the files of a video. The renderer decodes the pictures, and the export
and the browser play the clips.

<!-- cargo-rdme end -->
