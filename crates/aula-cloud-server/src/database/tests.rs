use super::open;

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_write_new_names() {
    for change in [
        // Another text of the file.
        "UPDATE _sqlx_migrations SET checksum = x'00'",
        // A file that this version does not have.
        "INSERT INTO _sqlx_migrations SELECT 2, description, installed_on, success, checksum, execution_time
         FROM _sqlx_migrations",
    ] {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("aula-cloud.sqlite");
        open(&file).await.unwrap().close().await;
        // The same text.
        let database = open(&file).await.unwrap();
        sqlx::raw_sql(change).execute(&database).await.unwrap();
        database.close().await;
        let error = open(&file).await.unwrap_err().to_string();
        assert!(error.contains("write new names in the settings `databaseFileName` and `repositoriesFolderName`"), "{error}");
    }
}
