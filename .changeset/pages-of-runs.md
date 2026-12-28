---
"@beff/aula-cli": patch
---

aula-cloud: the tab **Runs** takes the place of the tab **Builds**, and shows with code mode on and off. It lists the runs of builds and of downloads: the queue at its top, then the runs that ended. Each run has one page with its state, its steps, its log, its errors, **Stop**, **Move to top** and **Retry**. Retry starts a new run and opens its page. The page of a commit has its build with its runs, and the tab **Downloads** names the newest run of each file that is not ready. The new paths are `/<org>/runs` and `/<org>/projects/<address>/runs/<run>`. **Restart** is gone: stop the run, then retry it.
