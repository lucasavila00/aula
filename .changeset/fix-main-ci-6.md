---
"@beff/aula": patch
---

Fix the package build and the internal option type names. The package declarations now name
their relative imports with `.js`, so the generated colour palette declaration has a shipped
loader, and the hand-written shape style and angle option types no longer mirror WIT type names
while `m` keeps `StyleOptions` and `AngleOptions`. No API or behavior changes.
