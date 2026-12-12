---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Each package ships its `CHANGELOG.md` in its tarball, so a bump finds the release notes in `node_modules`, and each README has an Upgrading section that points to it (#1401, #1399). The entries of 0.28.0 and 0.29.0 now also state the migration for `caption-overlap` (move each flagged text above y −2, Pictures 12), for `layout-contrast` (use a colour with a contrast of 4.5:1 or more on its background) and for the removal of `--voice` from `check`, `timeline` and `preview` (remove it from each script that passes it to those commands).
