# ADR 27: Before aula v1, we can reset an install of aula-cloud

An update of an install keeps its data. This is the default, also before aula v1. A change of the tables of the database is a new file: [the migrations](46-cloud-server.md#the-migrations) has the rule.

Before aula v1, a reset stays possible for a big change, when it costs too much work to keep the data. A reset starts the server with new, empty data. The change of the format of a stored file or of a link is then in place, with no code that reads the old form.

This rule applies to the install. The shared [asset host](38-asset-host.md) is independent.
