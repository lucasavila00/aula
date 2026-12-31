---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula timeline` prints an error in the same way as `aula check`.

Before: an error in a file that the chapter imports had a line and no file, and its second line started too far to the left.

```text
## 1
              1:7 error[thrown]: kit broke
    caused by: why
```

Now: the file is above the error, and each line starts at one column.

```text
## 1
              kit/box.ts
                1:7 error[thrown]: kit broke
                    caused by: why
```

- A fix of two lines has its second line below its first one, in each command.
- `aula timeline` and `aula preview` print the fix of a type error one time, also when another finding has the same fix.
- `aula timeline` shows a control character in a fix as its code (`\u{1b}`), as the other commands do.
