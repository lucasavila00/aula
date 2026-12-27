# aula-results

<!-- cargo-rdme start -->

The results that aula keeps on the disk, so that the next command does not make them again: where each kind is, and
the job that cleans the folders.

It is a separate crate because two programs clean the folders: the background process of `aula`
(`crates/aula-daemon`), and the git + build server of aula-cloud (`crates/aula-cloud-git-build`), which does not have
the runtime of the commands.

## The layers

A layer is one kind of result. `storage` is the table with the place of each one. The folders are in the asset cache,
next to `cdn/`, which has the files that aula downloads. `cdn/` is no layer, and the job never looks at it.

Each folder has a limit (`CacheLimits`):

| Where | The limits |
| --- | --- |
| aula-cloud | `cache` of the settings file of the install, with each folder |
| A computer | `cache` of `~/.config/aula/config.jsonc` (`Config` of `crates/aula-daemon`), and `BUILT_IN` for the other folders |

## The cleaning

`clean` removes the files that nobody used for the time of the limit of their folder (`FolderLimit`). When the folder is
still too large, it removes the files that nobody used for the longest time, until the folder fits. The two programs call it
every 10 minutes (`EVERY`). A result that is gone is made again.

The last use of a file is the later one of its access time and its modified time:

| Mount option of the file system | What the access time says |
| --- | --- |
| `relatime`, the default of Linux | The last read, but it can be 24 hours too early: Linux writes it one time in 24 hours |
| `noatime` | The time when the file was made. A read does not change it. |

So a file with a use in the last 2 days (`RECENT`) always stays, also when the folder is too large. A build
takes 60 minutes at most, and it does not lose a file that it made or read. A command that finds a file and reads it only
later sets its modified time, when that time is older than one day.

A program writes a result to `<name>.part`, and has the lock of this file until the result has its name. The job never removes a
file whose lock is taken. The file of a program that was killed has no lock, and goes as each other one.

The job removes no folder: a command can write a file into it at the same moment.

<!-- cargo-rdme end -->
