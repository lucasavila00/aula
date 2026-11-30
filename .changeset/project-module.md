---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

A project is one TypeScript module: `export default defineProject({ title, article, storyboard, readings, sections })`, with the section scenes imported in order. The workspace's `package.json` `"lonim"` field names one `entry` module whose default export lists the projects. `recipe.json`, `readings.json`, the project-level `storyboard.md`, `NN-` section folders and the word "recipe" are gone: commands name a project by the slug of its title or by its index.
