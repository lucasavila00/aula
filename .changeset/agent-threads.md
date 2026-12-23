---
"@beff/aula-cli": minor
---

aula-cloud: an agent works with the review threads of a draft for a person. It reads them (`threads`), answers and closes one with the commit that does what the thread asks (`answer`), and starts one when the person asks for it (`start_thread`). It can take back a thread that it wrote (`archive`), but never one that has a message of a person. An open thread has the button **Ask agent**, which gives a prompt for the agent. The page **Activity** says if a person or their agent did an action.
