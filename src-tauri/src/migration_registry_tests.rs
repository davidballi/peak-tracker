use super::*;
use sqlx::migrate::MigrateError;

async fn database(version: i64) -> SqliteConnection {
    let mut conn = SqliteConnection::connect("sqlite::memory:").await.unwrap();
    let migrations: Vec<_> = originals()
        .into_iter()
        .filter(|m| m.version <= version)
        .collect();
    migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    conn
}

async fn upgrade(conn: &mut SqliteConnection) -> Result<(), MigrateError> {
    let migrations = select_registry(conn).await.unwrap();
    migrator(&migrations).await?.run_direct(conn).await
}

async fn history(conn: &mut SqliteConnection) -> Vec<(i64, String, Vec<u8>, bool, i64)> {
    sqlx::query_as("SELECT version, installed_on, checksum, success, execution_time FROM _sqlx_migrations ORDER BY version")
        .fetch_all(conn).await.unwrap()
}

async fn seed_reordered(conn: &mut SqliteConnection) {
    sqlx::raw_sql("INSERT INTO program_templates (id, name) VALUES ('peak-strength-v1', 'Wave');
        INSERT INTO programs (id, name, source_template_id) VALUES ('p', 'Custom', 'peak-strength-v1');
        INSERT INTO days (id, program_id, day_index, name) VALUES ('empty', 'p', 0, 'Empty'), ('ohp', 'p', 1, 'Renamed'), ('squat', 'p', 2, 'Renamed'), ('archived', 'p', 3, 'Archived');
        INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, archived_at) VALUES
          ('o', 'ohp', 4, 'ohp', 'Renamed press', 'absolute', NULL),
          ('s', 'squat', 3, 'squat', 'Renamed squat', 'absolute', NULL),
          ('old', 'ohp', 99, 'old', 'Archived accessory', 'acc', '2026-01-01'),
          ('ao', 'archived', 0, 'ohp', 'Archived press', 'absolute', '2026-01-01');")
        .execute(conn).await.unwrap();
}

#[tokio::test]
async fn fresh_install_and_fixed_variant_rerun_preserve_history() {
    let mut conn = SqliteConnection::connect("sqlite::memory:").await.unwrap();
    upgrade(&mut conn).await.unwrap();
    let before = history(&mut conn).await;
    assert_eq!(before.len(), 15);
    for version in [11, 12] {
        let selected = select_registry(&mut conn).await.unwrap();
        let migration = &selected[(version - 1) as usize];
        assert_ne!(migration.sql, originals()[(version - 1) as usize].sql);
    }
    upgrade(&mut conn).await.unwrap();
    assert_eq!(history(&mut conn).await, before);
}

#[tokio::test]
async fn original_fully_applied_database_upgrades_without_replaying() {
    let mut conn = database(10).await;
    seed_reordered(&mut conn).await;
    sqlx::query("DELETE FROM days WHERE id = ?")
        .bind("empty")
        .execute(&mut conn)
        .await
        .unwrap();
    // Give historical 011 its expected nonempty day 0 and day 2.
    sqlx::query("UPDATE days SET day_index = ? WHERE id = ?")
        .bind(0)
        .bind("squat")
        .execute(&mut conn)
        .await
        .unwrap();
    sqlx::query("UPDATE days SET day_index = ? WHERE id = ?")
        .bind(2)
        .bind("ohp")
        .execute(&mut conn)
        .await
        .unwrap();
    let migrations: Vec<_> = originals()
        .into_iter()
        .filter(|m| m.version <= 14)
        .collect();
    migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    // A user's edits to previously migrated accessories must not be replayed.
    sqlx::query("UPDATE exercises SET name = ?, default_weight = ? WHERE exercise_key = ?")
        .bind("My accessory")
        .bind(123)
        .bind("landmine_press")
        .execute(&mut conn)
        .await
        .unwrap();
    let before = history(&mut conn).await;
    let exercises: Vec<(String, String, String, f64)> =
        sqlx::query_as("SELECT id, day_id, name, default_weight FROM exercises ORDER BY id")
            .fetch_all(&mut conn)
            .await
            .unwrap();
    upgrade(&mut conn).await.unwrap();
    assert_eq!(&history(&mut conn).await[..14], before.as_slice());
    let after: Vec<(String, String, String, f64)> =
        sqlx::query_as("SELECT id, day_id, name, default_weight FROM exercises ORDER BY id")
            .fetch_all(&mut conn)
            .await
            .unwrap();
    assert_eq!(exercises, after);
    upgrade(&mut conn).await.unwrap();
}

#[tokio::test]
async fn pending_upgrades_use_stable_keys_and_skip_empty_or_archived_days() {
    let mut conn = database(10).await;
    seed_reordered(&mut conn).await;
    let before = history(&mut conn).await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(&history(&mut conn).await[..10], before.as_slice());
    let rows: Vec<(String, String, i64)> = sqlx::query_as("SELECT day_id, exercise_key, exercise_index FROM exercises WHERE archived_at IS NULL ORDER BY day_id, exercise_index")
        .fetch_all(&mut conn).await.unwrap();
    assert_eq!(
        rows,
        vec![
            ("ohp".into(), "landmine_press".into(), 0),
            ("ohp".into(), "ohp".into(), 1),
            ("ohp".into(), "side_lying_abd".into(), 2),
            ("squat".into(), "squat".into(), 0),
            ("squat".into(), "spanish_squat_iso".into(), 1),
        ]
    );
    upgrade(&mut conn).await.unwrap();
}

#[tokio::test]
async fn original_11_and_pending_fixed_12_can_coexist() {
    let mut conn = database(11).await;
    seed_reordered(&mut conn).await;
    upgrade(&mut conn).await.unwrap();
    let selected = select_registry(&mut conn).await.unwrap();
    assert_eq!(selected[10].sql, originals()[10].sql);
    assert_ne!(selected[11].sql, originals()[11].sql);
    let days: Vec<String> =
        sqlx::query_scalar("SELECT day_id FROM exercises WHERE exercise_key = ?")
            .bind("landmine_press")
            .fetch_all(&mut conn)
            .await
            .unwrap();
    assert_eq!(days, vec!["ohp"]);
    upgrade(&mut conn).await.unwrap();
}

#[tokio::test]
async fn unknown_11_or_12_checksums_still_fail_sqlx_validation() {
    for version in [11, 12] {
        let mut conn = database(version - 1).await;
        let mut migrations: Vec<_> = originals()
            .into_iter()
            .filter(|m| m.version <= version)
            .collect();
        migrations.last_mut().unwrap().sql = "SELECT 1; -- unrecognized released variant";
        migrator(&migrations)
            .await
            .unwrap()
            .run_direct(&mut conn)
            .await
            .unwrap();
        let before = history(&mut conn).await;
        assert!(
            matches!(upgrade(&mut conn).await, Err(MigrateError::VersionMismatch(v)) if v == version)
        );
        assert_eq!(history(&mut conn).await, before);
    }
}

#[tokio::test]
async fn older_migration_checksum_errors_are_not_bypassed() {
    let mut conn = database(8).await;
    let mut migrations: Vec<_> = originals().into_iter().filter(|m| m.version <= 9).collect();
    migrations.last_mut().unwrap().sql = "SELECT 1; -- unknown old migration";
    migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    let before = history(&mut conn).await;
    assert!(matches!(
        upgrade(&mut conn).await,
        Err(MigrateError::VersionMismatch(9))
    ));
    assert_eq!(history(&mut conn).await, before);
}

#[tokio::test]
async fn historical_11_failure_is_atomic_and_corrected_upgrade_recovers() {
    let mut conn = database(10).await;
    seed_reordered(&mut conn).await;
    let before = history(&mut conn).await;
    let migrations: Vec<_> = originals()
        .into_iter()
        .filter(|m| m.version <= 11)
        .collect();
    let error = migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap_err();
    assert!(error.to_string().contains("NOT NULL"), "{error}");
    assert_eq!(history(&mut conn).await, before);
    upgrade(&mut conn).await.unwrap();
}

#[tokio::test]
async fn missing_applied_versions_still_fail_sqlx_validation() {
    let mut conn = database(14).await;
    let mut migrations = originals();
    migrations.push(Migration {
        version: 16,
        description: "unknown_future",
        sql: "SELECT 1",
        kind: MigrationKind::Up,
    });
    migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    assert!(matches!(
        upgrade(&mut conn).await,
        Err(MigrateError::VersionMissing(16))
    ));
}

struct TestDatabase(std::path::PathBuf);

impl TestDatabase {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("forge-registry-{}.db", uuid::Uuid::new_v4())))
    }
}

impl Drop for TestDatabase {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
        let _ = std::fs::remove_file(format!("{}-wal", self.0.display()));
        let _ = std::fs::remove_file(format!("{}-shm", self.0.display()));
    }
}

#[tokio::test]
async fn startup_prepares_exact_file_and_plugin_registry_revalidates() {
    let file = TestDatabase::new();
    let selected = prepare(&file.0).await.unwrap();
    let options = SqliteConnectOptions::new().filename(&file.0);
    let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
    let before = history(&mut conn).await;
    // Same list/conversion handed to the plugin's load path, on a new connection.
    migrator(&selected)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    assert_eq!(history(&mut conn).await, before);
    conn.close().await.unwrap();
    let rerun = prepare(&file.0).await.unwrap();
    assert_eq!(selected[10].sql, rerun[10].sql);
    assert_eq!(selected[11].sql, rerun[11].sql);
}

#[tokio::test]
async fn startup_unknown_checksum_fails_repeatedly_without_changing_ledger() {
    let file = TestDatabase::new();
    let options = SqliteConnectOptions::new()
        .filename(&file.0)
        .create_if_missing(true);
    let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
    let mut migrations: Vec<_> = originals()
        .into_iter()
        .filter(|m| m.version <= 11)
        .collect();
    migrations.last_mut().unwrap().sql = "SELECT 1; -- unknown version 11";
    migrator(&migrations)
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    let before = history(&mut conn).await;
    conn.close().await.unwrap();
    for _ in 0..2 {
        let error = prepare(&file.0).await.err().expect("startup must fail");
        assert!(matches!(
            error.downcast_ref::<MigrateError>(),
            Some(MigrateError::VersionMismatch(11))
        ));
    }
    let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
    assert_eq!(history(&mut conn).await, before);
    conn.close().await.unwrap();
}
