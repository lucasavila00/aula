---
"@beff/aula-cloud": minor
---

A video link is now a page of the app. The address bar keeps `/r/<repository>/<video>/` or `/r/<repository>/@<commit>/<video>/`, the app's top bar shows above the video, and the video plays in a frame of the media origin. The media origin's signed grant works once: its id is kept in KV for 60 seconds, the media origin deletes it when it trades the grant for its cookie (`SameSite=None; Secure; Partitioned`) and redirects to the same URL without `?grant=`. Opening a frame URL with a used grant again gets 403. A public install shows the same page with no grant in the frame URL.
