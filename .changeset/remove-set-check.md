---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

`setCheck` and the warning `W-LINT-COMPONENT` are removed. A kit reports a problem in one way for each kind:

- A rule on the text is a paragraph check: `paragraph(check)` returns `Finding[]`.
- A rule on the picture reports from a move with `s.warn(code, message, at?)`. It reads the Mobjects that the kit made.

Migration:

- `mob.setCheck(fn)`: remove it. Run the check in the move that changes the picture, and report each problem with `s.warn("W-KIT-<PROBLEM>", message)`.
- `W-LINT-COMPONENT` → the `W-KIT-*` code that your kit gives to `s.warn`.
- The WIT method `set-check`, the host function `call-check` and its `check-result` are removed. In Rust, the kit component of a node (`Component`, `Mob::set_component`, `Mob::component`) is removed: nothing reads it now.
- The example kit's balance sheet does not check itself at each still. `sheet.problem()` still gives the balance problem; a move or a test can call it.
