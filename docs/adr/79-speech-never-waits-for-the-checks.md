# ADR 79: Speech never waits for the checks

A build speaks each sentence as soon as it knows the text, with every voice. It does not wait until `aula check` has no errors.

## Why

- A sentence that somebody asked for once is asked for again: the author corrects the video and builds it again, and most sentences are the same.
- aula stores each sentence. So the speech of a build that fails is not lost: the next build has it.
- A wait makes each build slower, also the builds with no error.

## The rules

1. **No speech request waits for a check.** This is the same for aula's own voices and for a speech server that costs money. The code has no special path for a voice that costs money.
2. **Each finished sentence is stored at once**, also when the build fails later.
3. **A build with errors still fails.** It gives the errors and no site.

**Example:** a video has 100 sentences and an error in one drawing. The first build speaks sentences until it fails. The author corrects the drawing and changes two sentences. The next build speaks only the sentences that are not stored.
