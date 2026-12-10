---
"@beff/aula-cli": patch
---

The CLI shares the machine with other programs (#1221). Before it starts a worker, the pool reads the free memory, and it starts the worker only when 1 GB stays free after the 384 MB of the worker. So a second `aula` command that runs at the same time starts fewer workers. When a task or a worker ends, the pool reads the free memory again and grows, up to one worker for each core. When tasks wait, no worker runs and the memory holds none, the command stops with an error that gives the numbers (for example `cannot start a worker: 0.9 GB free, a worker needs 0.4 GB and the system keeps 1 GB`). It does not wait. The main thread and each worker thread run at nice 10, so the desktop stays responsive. The output does not change.
