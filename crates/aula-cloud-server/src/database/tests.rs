use super::open;

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_write_new_names() {
    let folder = tempfile::tempdir().unwrap();
    let file = folder.path().join("aula-cloud.sqlite");
    open(&file).await.unwrap().close().await;
    // The same text.
    let database = open(&file).await.unwrap();
    // Another text of the file.
    sqlx::raw_sql("UPDATE _sqlx_migrations SET checksum = x'00'").execute(&database).await.unwrap();
    database.close().await;
    let error = open(&file).await.unwrap_err().to_string();
    assert!(
        error.contains(
            "write new names in the settings `databaseFileName` and `repositoriesFolderName`"
        ),
        "{error}"
    );
}
