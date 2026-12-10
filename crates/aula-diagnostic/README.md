# aula-diagnostic

<!-- cargo-rdme start -->

The one format in which the aula tools report a problem: the severity and the code, what is
wrong, the place, the source line and a hint for the fix.

It is a separate crate so that every part of aula reports a problem in the same shape. Agents
read these reports and act on them, so the format has one home.

<!-- cargo-rdme end -->
