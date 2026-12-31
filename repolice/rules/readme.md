# The README says what the package is

Each crate and each package has a `README.md`. After its title, it has these four parts, in this order. Other parts come after them.

1. `## What it is` says what kind of thing it is, in one sentence, with a name that a stranger knows. It says which words the package knows: general words, those of a video, or those of aula-cloud.
2. `## What it refuses` says what must never go in the package, and why. It names things that look right here and are not.
3. `## What it exports` names each concept of the API, and says why a thing of this kind has it. For a program, it names the commands, the paths or the calls, and who calls each one.
4. `## What it does not do` names the work that looks near, and the package that does it.

The text is true:

- The code does what the README says.
- The code has nothing that the README refuses.
- Each name in the README exists: a type, a function, a command, a file, another package.
- `## What it exports` leaves out no concept that another package uses.

The text describes the role of the package, and not the packages that use it. "`aula-cli` needs it" is not a reason for an export.

When a part is missing, the place is the title of the README.

The reasons are in [ADR 21](../../docs/adr/21-every-boundary-is-chosen.md).
