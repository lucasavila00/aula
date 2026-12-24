use super::open;

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_start_with_empty_volumes() {
    let folder = tempfile::tempdir().unwrap();
    open(folder.path()).await.unwrap().close().await;
    // The same text.
    let database = open(folder.path()).await.unwrap();
    // Another text of the file.
    sqlx::raw_sql("UPDATE _sqlx_migrations SET checksum = x'00'").execute(&database).await.unwrap();
    database.close().await;
    let error = open(folder.path()).await.unwrap_err().to_string();
    assert!(
        error.contains("start the server with new, empty volumes `data` and `builds`"),
        "{error}"
    );
}
