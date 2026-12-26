---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** the chapter field `camera` is now `ambientMotion`, and each chapter must change it.

```ts
export default AulaChapter({ id, heading, metaphor, ambientMotion: "breathe", timeline });
```

- The values `"breathe"`, `"drift"` and `"off"` and the picture do not change.
- The type `CameraMode` is now `AmbientMotion`.
- The errors `chapter-no-camera` and `chapter-bad-camera` are now `chapter-no-ambient-motion` and `chapter-bad-ambient-motion`.
- `aula timeline` writes `Ambient motion:` in place of `Camera:`, and the field `camera` of a chapter in the JSON of `aula check` is `ambientMotion`.
