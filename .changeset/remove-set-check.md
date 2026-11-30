---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

`setCheck` and the warning `W-LINT-COMPONENT` are removed. A kit reports a problem in one way: `c.warn(code, message, at?)`. A check that needs the whole chapter runs in `c.onEnd`. A check on the picture reads the Mobjects that the kit made, where the kit makes them or in `c.onEnd`.

Migration:

- `mob.setCheck(fn)`: remove it. Call the check where the kit changes the picture, or in `c.onEnd(fn)`, and report each problem with `c.warn("W-KIT-<PROBLEM>", message)`.
- `W-LINT-COMPONENT` → the `W-KIT-*` code that your kit gives in `c.warn`.
- The WIT method `set-check`, the host function `call-check` and its `check-result` are removed. In Rust, `Component::still_problem` is removed.
- The example kit's balance sheet does not check itself at each still. `sheet.problem()` still gives the balance problem; a chapter or a test can call it.
