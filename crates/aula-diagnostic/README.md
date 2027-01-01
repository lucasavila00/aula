# aula-diagnostic

<!-- cargo-rdme start -->

## What it is

The one form of a problem in aula, and its text for a terminal: the place, the severity, the code, what is wrong and the fix.
Agents read these reports and act on them, so each part of aula uses this form.

## What it refuses

- **How a problem is found.** Which problem it is, and its fix, is in the crate that finds it.
- **The stack of a JavaScript error.** To read it looks right here, because the result is a problem. But then each program
  has code for V8, and only the engine gets such a stack.
- **The name of a command.** The caller of a report gives the command that shows all the findings.

## What it exports

| Item | Why it is here |
| --- | --- |
| `Diagnostic` | One problem. The crates `miette` and `codespan` have the same |
| `Location`, `CallFrame`, `Severity` | The parts of a problem |
| `report` | The text of a list of problems: each file and each fix one time, and a limit for each code if the caller wants one |
| `plural` | A count and its word |
| `plain` | A text from the code of a project, safe for a terminal |
| `causes` | A Rust error and its causes, in one line |

## What it does not do

| Work | Who does it |
| --- | --- |
| Make a problem from a thrown JavaScript value | `aula-engine` |
| The order and the counts of the findings of a check, and their limit | `aula-check` |
| The form of `build.json`, which keeps findings | `aula-contract` |

<!-- cargo-rdme end -->
