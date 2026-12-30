# aula-results

<!-- cargo-rdme start -->

The results that aula keeps on the disk, so that the next command does not make them again: where each kind is, and
how large its folder can be. `crates/cached-dag` has the rest: the lock of a result, and the cleaning of the folders.

It is a separate crate because more than one program writes and cleans the folders: `aula`, whose background process
(`crates/aula-daemon`) cleans them, and the git + build server of aula-cloud (`crates/aula-cloud-git-build`), which does
not have the runtime of the commands. Each crate that writes a result takes the name of its folder from here.

## The layers

A layer is one kind of result. `folders` is the table with the place of each one. aula-cloud has one more layer, the npm
packages of the projects (`CloudLimits::folders`): on a computer, npm installs them. The folders are in the asset cache,
next to `cdn/`, which has the files that aula downloads. `cdn/` is no layer, and the cleaning never looks at it.

Each folder has a limit:

| Where | The limits |
| --- | --- |
| aula-cloud | `cache` of the settings file of the git + build server, with each folder (`CloudLimits`) |
| A computer | `cache` of `~/.config/aula/config.jsonc` (`Config` of `crates/aula-daemon`), and `BUILT_IN` for the other folders |

<!-- cargo-rdme end -->
