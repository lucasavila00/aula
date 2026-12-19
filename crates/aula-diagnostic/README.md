# aula-diagnostic

<!-- cargo-rdme start -->

The one format in which the aula tools report a problem: the place, the severity and the code,
and what is wrong. The report of a command adds the fixes, one time each.

It is a separate crate so that every part of aula reports a problem in the same shape. Agents
read these reports and act on them, so the format has one home.

<!-- cargo-rdme end -->
