---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

An updater gets its object and no `dt`: `addUpdater((object) => …)`. For a motion that repeats, use `m.Loop(animation)`. For a motion that ends, use an animation in `s.play`. A move can now read, change and fade each object that has an updater, so the error `real-clock-change` goes.

These names go from `m`: `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `AnimatedBoundary`, `TracedPath({ dissipatingTime })`, `StreamLines.startAnimation`, `StreamLines.endAnimation`, the nudge updaters of `VectorField`, `ChangeSpeed.addUpdater`, `ChangeSpeed({ affectsSpeedUpdaters })`, `getTimeBasedUpdaters`, `hasTimeBasedUpdater`, `s.addUpdater`, `s.removeUpdater`, `s.updateSelf`, `s.shouldUpdateMobjects` and the option `clock` of `addUpdater`. `update` and `updateMobjects` have no `dt` argument.
