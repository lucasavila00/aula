# aula-machine

<!-- cargo-rdme start -->

The cores and the memory of the computer, or of the container of the process.

It is a separate crate because two programs need them: the `aula` program (`crates/aula-daemon`), and the git + build server
of aula-cloud (`crates/aula-cloud-git-build`), which does not have the runtime of the commands.

<!-- cargo-rdme end -->
