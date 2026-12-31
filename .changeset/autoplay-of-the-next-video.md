---
"@beff/aula-cli": patch
---

The player opens the next video by itself, as YouTube does.

**Before:** at the end of a video, the player showed the next video and waited for a click.

**Now:** the end screen counts down 10 seconds, and then the next video plays. **Play now** opens it at once, and **Cancel** stops the countdown. A switch next to the captions button turns the autoplay off. The browser keeps that choice for all videos.

In aula-cloud, a next video that does not load no longer replaces the video that a person watches with an error.
