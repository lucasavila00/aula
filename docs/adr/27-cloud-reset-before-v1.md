# ADR 27: Before aula v1, we can reset an install of aula-cloud

Before aula v1, a release can need a reset of the install. A reset is a new folder in the setting `data`: the server starts with no data, and the old data stays in its own folder.

Change the format of a stored file or of a link in place. Before v1, code that reads old files costs more than the test data is worth. The tables of the database change in place too: [the migrations](46-cloud-server.md#the-migrations) has the rule.

This rule applies to the install. The shared [asset host](38-asset-host.md) is independent.
