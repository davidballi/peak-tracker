use super::*;
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

struct TestFile(std::path::PathBuf);

impl Drop for TestFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
        let _ = std::fs::remove_file(format!("{}-wal", self.0.display()));
        let _ = std::fs::remove_file(format!("{}-shm", self.0.display()));
    }
}

async fn fixture() -> (SqlitePool, Transactions, TestFile) {
    fixture_with_journal(sqlx::sqlite::SqliteJournalMode::Wal).await
}

async fn fixture_with_journal(
    journal: sqlx::sqlite::SqliteJournalMode,
) -> (SqlitePool, Transactions, TestFile) {
    let path = std::env::temp_dir().join(format!("forge-tx-{}.db", Uuid::new_v4()));
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true)
                .foreign_keys(true)
                .journal_mode(journal),
        )
        .await
        .unwrap();
    sqlx::raw_sql("CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent_id INTEGER REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED)")
        .execute(&pool).await.unwrap();
    (pool, Transactions::default(), TestFile(path))
}

#[tokio::test]
async fn pinned_reads_and_committed_visibility() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    let result = state
        .run(
            &token,
            "INSERT INTO parent VALUES (?)",
            vec![json!(7)],
            false,
        )
        .await
        .unwrap();
    assert_eq!(result["rowsAffected"], 1);
    assert_eq!(result["lastInsertId"], 7);
    assert_eq!(
        state
            .run(&token, "SELECT id FROM parent", vec![], true)
            .await
            .unwrap(),
        json!([{ "id": 7 }])
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        0
    );
    state.finish(&token, true).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        1
    );
    assert!(state.run(&token, "SELECT 1", vec![], true).await.is_err());
}

#[tokio::test]
async fn partial_failure_rolls_back_and_releases_exclusion() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    assert!(state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .is_err());
    assert!(state.finish(&token, true).await.is_err());
    let next = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    assert_eq!(
        state
            .run(&next, "SELECT count(*) AS n FROM parent", vec![], true)
            .await
            .unwrap(),
        json!([{ "n": 0 }])
    );
    state.finish(&next, false).await.unwrap();
}

#[tokio::test]
async fn submitted_commit_waits_for_sqlite_even_after_expiry() {
    // A shared read lock allows BEGIN IMMEDIATE and writes, but in rollback
    // journal mode COMMIT cannot finish until that reader releases its lock.
    let (pool, state, _file) = fixture_with_journal(sqlx::sqlite::SqliteJournalMode::Delete).await;
    let mut reader = pool.begin().await.unwrap();
    sqlx::query("SELECT id FROM parent")
        .fetch_all(&mut *reader)
        .await
        .unwrap();
    let token = state.begin(&pool, LIFETIME).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    let deadline = Instant::now() + Duration::from_millis(50);
    state.active.lock().await.as_mut().unwrap().deadline = deadline;
    let (committed, ()) = tokio::join!(
        biased;
        state.finish(&token, true),
        async {
            tokio::time::sleep_until(deadline + Duration::from_millis(25)).await;
            reader.rollback().await.unwrap();
        }
    );
    committed.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT id FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        1
    );
}

#[tokio::test]
async fn deferred_foreign_key_commit_failure_rolls_back() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    state
        .run(&token, "INSERT INTO child VALUES (99)", vec![], false)
        .await
        .unwrap();
    assert!(state.finish(&token, true).await.is_err());
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn concurrent_begin_waits_and_expiry_rolls_back() {
    let (pool, state, _file) = fixture().await;
    let token = state
        .begin(&pool, Duration::from_millis(100))
        .await
        .unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    assert!(tokio::time::timeout(
        Duration::from_millis(20),
        state.begin(&pool, Duration::from_secs(60))
    )
    .await
    .is_err());
    let next = tokio::time::timeout(
        Duration::from_secs(2),
        state.begin(&pool, Duration::from_secs(60)),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(
        state
            .run(&next, "SELECT count(*) AS n FROM parent", vec![], true)
            .await
            .unwrap(),
        json!([{ "n": 0 }])
    );
    assert!(state.finish(&token, true).await.is_err());
    state.finish(&next, false).await.unwrap();
}

#[tokio::test]
async fn json_binding_and_typed_rows() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    let rows = state
        .run(
            &token,
            "SELECT ? AS i, ? AS r, ? AS s, ? AS n, ? AS b, ? AS j, x'00ff' AS blob",
            vec![
                json!(42),
                json!(1.5),
                json!("hello"),
                Value::Null,
                json!(true),
                json!({"a": 1}),
            ],
            true,
        )
        .await
        .unwrap();
    assert_eq!(
        rows,
        json!([{ "i": 42, "r": 1.5, "s": "hello", "n": null, "b": 1, "j": "{\"a\":1}", "blob": [0, 255] }])
    );
    state.finish(&token, false).await.unwrap();
}

#[tokio::test]
async fn explicit_rollback_and_token_isolation() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    assert!(state
        .run("wrong-token", "DELETE FROM parent", vec![], false)
        .await
        .is_err());
    state.finish("wrong-token", false).await.unwrap();
    assert!(state.finish("wrong-token", true).await.is_err());
    state.finish(&token, false).await.unwrap();
    state.finish(&token, false).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn foreign_keys_allow_parent_and_child_in_same_transaction() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO child VALUES (1)", vec![], false)
        .await
        .unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    state.finish(&token, true).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM child")
            .fetch_one(&pool)
            .await
            .unwrap(),
        1
    );
}

#[tokio::test]
async fn invalid_sql_aborts_prior_writes() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    assert!(state
        .run(&token, "SELECT * FROM nonexistent", vec![], true)
        .await
        .is_err());
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        0
    );
}

#[tokio::test]
async fn transaction_control_cannot_escape_atomic_callback() {
    let (pool, state, _file) = fixture().await;
    let token = state.begin(&pool, Duration::from_secs(60)).await.unwrap();
    state
        .run(&token, "INSERT INTO parent VALUES (1)", vec![], false)
        .await
        .unwrap();
    assert!(state
        .run(&token, "SELECT 1; COMMIT", vec![], false)
        .await
        .is_err());
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM parent")
            .fetch_one(&pool)
            .await
            .unwrap(),
        0
    );
}

#[test]
fn query_validation_handles_comments_and_quoted_semicolons() {
    for sql in [
        "SELECT ';' AS s; -- trailing",
        "/* lead */ WITH x AS (SELECT 1) SELECT * FROM x",
        "SELECT 'it''s; fine', \"a;\", `b;`, [c;] /* ; */;",
        "SELECT CASE WHEN 1 THEN 2 END",
    ] {
        assert!(validate_sql(sql).is_ok(), "{sql}");
    }
    for sql in [
        "BEGIN",
        "-- comment\nCOMMIT",
        "ROLLBACK",
        "END",
        "SAVEPOINT x",
        "RELEASE x",
        "PRAGMA foreign_keys=OFF",
        "SELECT 1; /* comment */ COMMIT",
        "SELECT 1; SELECT 2",
        "/* only comment */",
        "",
    ] {
        assert!(validate_sql(sql).is_err(), "{sql}");
    }
}
