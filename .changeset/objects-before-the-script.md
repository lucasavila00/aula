---
"@beff/aula-method": minor
---

The work on a video has five steps: the sources, the plan, the objects, the script and the storyboard, and the animation. The agent now draws the objects of the video before it writes the script: an SVG file for each icon, a function for each object in `assets.ts`, and one picture of all of them with `aula draw`. Before, it drew them at the start of the animation.

"Asset" now means only an object of `assets.ts`. The method called the sources, the script, the storyboard and the animation "assets" too, and it now calls them steps. When a person rejects one object, the agent makes only that object again.
