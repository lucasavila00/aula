---
"@beff/aula-cli": minor
---

`aula site` gives each video its own URL (#904). It writes `<out>/<video>/index.html` for each video, where `<video>` is the name of the project. The page opens that video, ready to play. A click on a video in the list changes the URL of the page, and the back and forward buttons of the browser move between the list and the videos. Each video page has its own title and Open Graph tags (`og:title`, and `og:description` from the first paragraph of the video), so a link in a chat shows the name of the video. A name that is not a video shows the list.
