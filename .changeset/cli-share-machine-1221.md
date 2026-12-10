---
"@beff/aula-cli": patch
---

The CLI shares the machine with other programs (#1221). Before it starts a worker, the pool reads the free memory, and it starts the worker only when 1 GB stays free after the 384 MB of the worker. So a second `aula` command that runs at the same time starts fewer workers. When a task or a worker ends, the pool reads the free memory again and grows, up to one worker for each core. When tasks wait, no worker runs and the memory holds none, the command waits for memory up to 60 s: every 5 s it reads the free memory again and writes one line on stderr. If no worker can start after 60 s, the command stops with an error that gives the numbers and says to run it again later. The main thread and each worker thread run at nice 10, so the desktop stays responsive. The output does not change.
