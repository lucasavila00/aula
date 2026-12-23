use super::open;

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_start_with_empty_volumes() {
    for change in [
        // Another text of the file.
        "UPDATE _sqlx_migrations SET checksum = x'00'",
        // A file that this version does not have.
        "INSERT INTO _sqlx_migrations SELECT 2, description, installed_on, success, checksum, execution_time
         FROM _sqlx_migrations",
    ] {
        let folder = tempfile::tempdir().unwrap();
        open(folder.path()).await.unwrap().close().await;
        // The same text.
        let database = open(folder.path()).await.unwrap();
        sqlx::raw_sql(change).execute(&database).await.unwrap();
        database.close().await;
        let error = open(folder.path()).await.unwrap_err().to_string();
        assert!(error.contains("start the server with new, empty volumes `data` and `builds`"), "{error}");
    }
}
