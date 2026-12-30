# aula-alloc

<!-- cargo-rdme start -->

A global allocator that counts the allocations of a program: how many, how many bytes, and the most bytes at the
same time. The benchmark `aula-bench` shows the counts, and the tests of other crates use them to show that a hot
path does not allocate.

<!-- cargo-rdme end -->
