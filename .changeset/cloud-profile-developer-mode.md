---
"@beff/aula-cloud": patch
"@beff/aula-player": patch
---

Every page of aula-cloud and every video page has a profile menu in the top bar. It shows the
signed-in person's name and email, **Developer mode** and **Sign out**. Developer mode is off by
default: a repository page has no **Code** tab and a branch page has no **Code diff against main**
section until the person turns it on. The setting belongs to the person and stays after a sign-out.

Developer mode hides the code; it does not protect it (ADR 25): the URL of the Code tab still
works. The Worker keeps the preference in the D1 table `preferences`, made on first use with no
migration.
