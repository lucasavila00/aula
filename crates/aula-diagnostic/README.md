# aula-diagnostic

<!-- cargo-rdme start -->

## What it is

The one form of what a program of aula says to a person or to an agent: a problem, the report of many problems, and each number
in a message. A problem has the place, the severity, the code, what is wrong and the fix. A number is a count, a length of time,
the size of a file or an amount of memory. The programs and the servers of aula use this form, so that the same problem and the
same number look the same at each place.

## What it refuses

- **How a problem is found.** Which problem it is, and its fix, is in the crate that finds it.
- **The stack of a JavaScript error.** To read it looks right here, because the result is a problem. But then each program
  has code for V8, and only the engine gets such a stack.
- **A number that a program reads**, such as a setting, a time in a file of captions or a position in the progress of a download.
  The comma of a count would break it.
- **The name of a command.** The caller of a report gives the command that shows all the findings.

## What it exports

| Item | Why it is here |
| --- | --- |
| `Diagnostic` | One problem. The crates `miette` and `codespan` have the same |
| `Location`, `CallFrame`, `Severity` | The parts of a problem |
| `report` | The text of a list of problems: each file and each fix one time, and a limit for each code if the caller wants one |
| `count`, `plural` | A count, and a count with its word: `1,000 files` |
| `duration_text` | A length of time: `12.4 s` or `1 h 2 min 3 s` |
| `position_text` | A place in a video or in a chapter: `64.5 s` |
| `file_size`, `FileSize`, `FileSizeUnit` | The size of a file, rounded up: `2 KB`, `1.2 MB` or `84 MB`. The pages of aula-cloud get the amount, its decimals and the unit, and write them in the language |
| `memory`, `Memory` | An amount of memory: `1.3 GB` |
| `KILOBYTE`, `MEGABYTE`, `GIGABYTE` | The bytes of each unit: a file has units of 1,000, and memory of 1024 |
| `plain` | A text from the code of a project, safe for a terminal |
| `causes` | A Rust error and its causes, in one line |

## What it does not do

| Work | Who does it |
| --- | --- |
| Make a problem from a thrown JavaScript value | `aula-engine` |
| The order and the counts of the findings of a check, and their limit | `aula-check` |
| The form of `build.json`, which keeps findings | `aula-contract` |

<!-- cargo-rdme end -->
