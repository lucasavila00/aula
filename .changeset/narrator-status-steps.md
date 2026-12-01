---
"@beff/aula-cli": patch
---

The web app's status line names the current step. After the narrator's download, the Pages build shows "Starting the narrator…", then "Narrating chapter N of M…" and "Drawing chapter N of M…". A step that takes longer than usual says so. Before, the status stayed on "Loading the narrator (100%)…" until the first speech was ready. The narrator worker checks for a WebGPU adapter before it downloads the model. An error shows its message and stops the playback, so the spinner does not wait for a build that stopped.
