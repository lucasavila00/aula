# aula-engine

<!-- cargo-rdme start -->

The engine of a chapter. It plays the chapter's items on the narration clock, so that each
animation starts and ends on the words that it shows, and it measures the stage after each
animation of the order pass (the facts that the rules of a kit read).

It is a separate crate because it is the one place where a chapter meets time. The object model
below it knows no time, and the parts above it only read what it records. It does no I/O: the
caller gives the narration and takes the frames.

<!-- cargo-rdme end -->
