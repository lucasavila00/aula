# ADR 42: The database has only forward migrations

The database is the D1 database of an aula-cloud install. A migration is a numbered SQL file in `packages/aula-cloud/migrations/`. Wrangler applies each file one time, in the order of the numbers.

## Rules that apply now

1. A change of the database is a new migration file. A released file never changes.
2. A migration goes only forward. There is no file that undoes a migration. To undo a change, write a new migration.
3. A migration first adds. A later release removes a table or a column, when no server code uses it.
4. Each deploy applies the migrations before the new server code. The first deploy does too: the script of a deploy creates the database, if there is none, before the migrations.

## Rules that apply from v1

5. An install upgrades from each 1.x release to each later 1.x release with the same commands.
   - The upgrade keeps all the data of the install.
   - Only a new major version removes a table or a column.
   - New server code reads the files that an old release wrote in R2. A change of a file format only adds optional fields.

## How to write a migration file

| Rule | Reason |
| --- | --- |
| A new column can be null or has a default value. | The old server code runs until the deploy ends. It does not write the new column. |
| Do not drop a table that another table references. | `DROP TABLE pipelines` also deletes the rows of `pipeline_steps`. |

## Why

Wrangler records the name of each file that it applied. It does not apply a changed file again, so two installs could have different tables. The old server code runs while the migrations run, so it must work with the old tables and with the new tables.
