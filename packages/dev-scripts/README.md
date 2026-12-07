# dev-scripts

The scripts and the repository-wide tests of aula, such as the test runner, the lint plugin and the test of the package boundaries.

It is a separate package because it is tooling. It can import every package, and no package imports it. Keeping it apart keeps that rule simple, and keeps it out of what aula ships.
