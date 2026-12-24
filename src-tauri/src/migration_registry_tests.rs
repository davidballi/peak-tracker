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
    let selected = upgrade(&mut conn).await.unwrap();
    let before = history(&mut conn).await;
    assert_eq!(before.len(), originals().len());
    for version in [11, 12] {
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
    let selected = upgrade(&mut conn).await.unwrap();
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
        version: 999,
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
        Err(MigrateError::VersionMissing(999))
    ));
}

async fn seed_classic(conn: &mut SqliteConnection) {
    sqlx::raw_sql(
        "INSERT INTO program_templates (id, name) VALUES ('531-classic-v1', 'Classic');
         INSERT INTO exercise_templates
           (id, template_id, day_index, exercise_index, exercise_key, name, category, is_wave)
           VALUES ('et', '531-classic-v1', 0, 0, '531_squat', 'Squat', 'absolute', 1);
         INSERT INTO wave_config_templates VALUES ('ct', 'et', 300);
         INSERT INTO wave_warmup_templates VALUES
           ('wu0','ct',0,5,0.40),('wu1','ct',1,5,0.50),('wu2','ct',2,3,0.60);
         INSERT INTO wave_week_templates VALUES
           ('a','ct',0,'Wk1 (5s)'), ('b','ct',1,'Wk2 (3s)'),
           ('c','ct',2,'Wk3 (1s)'), ('d','ct',3,'Wk4 (deload)');
         INSERT INTO wave_week_set_templates (id, wave_week_id, set_index, reps, percentage) VALUES
           ('a0','a',0,5,0.65),('a1','a',1,5,0.75),('a2','a',2,5,0.85),
           ('b0','b',0,3,0.70),('b1','b',1,3,0.80),('b2','b',2,3,0.90),
           ('c0','c',0,5,0.75),('c1','c',1,3,0.85),('c2','c',2,1,0.95),
           ('d0','d',0,5,0.40),('d1','d',1,5,0.50),('d2','d',2,5,0.60);
         INSERT INTO programs (id, name, source_template_id) VALUES
           ('fork','Renamed','531-classic-v1'), ('custom','Custom','531-classic-v1'),
           ('other','Other',NULL), ('extra','Extra','531-classic-v1');
         INSERT INTO days (id, program_id, day_index, name) SELECT id, id, 0, name FROM programs;
         INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category, is_wave)
           SELECT id, id, 0, '531_squat', 'Renamed squat', 'absolute', 1 FROM days;
         INSERT INTO wave_configs SELECT id, id, 275 FROM exercises;
         INSERT INTO wave_warmups
           SELECT c.id || t.id, c.id, t.set_index, t.reps, t.percentage
           FROM wave_configs c CROSS JOIN wave_warmup_templates t;
         INSERT INTO wave_weeks
           SELECT c.id || t.id, c.id, t.week_index, t.label
           FROM wave_configs c CROSS JOIN wave_week_templates t;
         INSERT INTO wave_week_sets
           SELECT c.id || t.id, c.id || t.wave_week_id, t.set_index, t.reps, t.percentage, t.is_backoff
           FROM wave_configs c CROSS JOIN wave_week_set_templates t;",
    )
    .execute(conn)
    .await
    .unwrap();
}

async fn prescription(conn: &mut SqliteConnection, config: &str) -> Vec<(i64, i64, i64, f64)> {
    sqlx::query_as(
        "SELECT -1 AS week_index, set_index, reps, percentage FROM wave_warmup_templates WHERE wave_config_id = ?1
         UNION ALL SELECT week_index, set_index, reps, percentage FROM wave_week_templates w
           JOIN wave_week_set_templates s ON s.wave_week_id = w.id WHERE w.wave_config_id = ?1
         UNION ALL SELECT -1, set_index, reps, percentage FROM wave_warmups WHERE wave_config_id = ?1
         UNION ALL SELECT week_index, set_index, reps, percentage FROM wave_weeks w
           JOIN wave_week_sets s ON s.wave_week_id = w.id WHERE w.wave_config_id = ?1
         ORDER BY 1, 2",
    )
    .bind(config)
    .fetch_all(conn)
    .await
    .unwrap()
}

#[tokio::test]
async fn classic_repair_requires_a_complete_005_fingerprint_for_forks() {
    let mut conn = database(4).await;
    seed_classic(&mut conn).await;
    let classic = prescription(&mut conn, "ct").await;
    migrator(&originals()[..15])
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    assert_ne!(prescription(&mut conn, "fork").await, classic);
    sqlx::raw_sql(
        "UPDATE wave_week_sets SET percentage = 0.88 WHERE id = 'customb1';
         INSERT INTO wave_warmups VALUES ('duplicate', 'extra', 2, 3, 0.60);",
    )
    .execute(&mut conn)
    .await
    .unwrap();
    let custom = prescription(&mut conn, "custom").await;
    let other = prescription(&mut conn, "other").await;
    let extra = prescription(&mut conn, "extra").await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(prescription(&mut conn, "ct").await, classic);
    assert_eq!(prescription(&mut conn, "fork").await, classic);
    assert_eq!(prescription(&mut conn, "custom").await, custom);
    assert_eq!(prescription(&mut conn, "other").await, other);
    assert_eq!(prescription(&mut conn, "extra").await, extra);
}

#[tokio::test]
async fn pending_005_cannot_erase_classic_edits_before_the_repair() {
    let mut conn = database(4).await;
    seed_classic(&mut conn).await;
    sqlx::raw_sql(
        "UPDATE wave_warmups SET reps = 8 WHERE id = 'customwu1';
         UPDATE wave_week_sets SET percentage = 0.88 WHERE id = 'customb1';",
    )
    .execute(&mut conn)
    .await
    .unwrap();
    let custom = prescription(&mut conn, "custom").await;
    let classic = prescription(&mut conn, "ct").await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(prescription(&mut conn, "custom").await, custom);
    assert_eq!(prescription(&mut conn, "ct").await, classic);
    assert_eq!(prescription(&mut conn, "fork").await, classic);
}

async fn five_blocks() -> SqliteConnection {
    let mut conn = database(5).await;
    sqlx::raw_sql(
        "INSERT INTO programs (id, name, block_num) VALUES ('p', 'Five', 5), ('q', 'Two', 2);
         INSERT INTO days (id, program_id, day_index, name) VALUES ('a','p',0,'A'), ('b','q',0,'B');
         INSERT INTO exercises (id, day_id, exercise_index, exercise_key, name, category)
           VALUES ('lift','a',0,'squat','Squat','absolute'), ('press','b',0,'bench','Bench','absolute');
         INSERT INTO workout_logs (id, program_id, day_id, block_num, week_index, started_at) VALUES
           ('one','p','a',1,0,'2001-01-01'), ('two','p','a',2,0,'2001-02-01'),
           ('three','p','a',3,0,'2001-03-01'), ('four','p','a',4,0,'2001-04-01'),
           ('five','p','a',5,0,'2001-05-01'), ('low','q','b',1,0,'2001-01-01');
         INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed)
           VALUES ('s','one','lift',0,225,5,1);
         INSERT INTO training_maxes (id, exercise_id, block_num, value, source) VALUES
           ('x','lift',1,260,'template'), ('y','press',2,150,'manual');",
    )
    .execute(&mut conn)
    .await
    .unwrap();
    conn
}

async fn block_numbers(conn: &mut SqliteConnection) -> Vec<(String, i64)> {
    sqlx::query_as(
        "SELECT id, block_num FROM programs UNION ALL SELECT id, block_num FROM workout_logs
         UNION ALL SELECT id, block_num FROM training_maxes ORDER BY id",
    )
    .fetch_all(conn)
    .await
    .unwrap()
}

#[tokio::test]
async fn pending_006_keeps_real_blocks_in_every_program_and_validates_the_original_sql() {
    let mut conn = five_blocks().await;
    let before = block_numbers(&mut conn).await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(block_numbers(&mut conn).await, before);
    assert_eq!(
        history(&mut conn).await[5].2,
        sqlx_migration(&originals()[5]).checksum.as_ref()
    );
    upgrade(&mut conn).await.unwrap();
    sqlx::query("UPDATE programs SET block_num = block_num + 1 WHERE id = 'p'")
        .execute(&mut conn)
        .await
        .unwrap();
    assert_eq!(position(&mut conn).await, (6, 0));
}

async fn position(conn: &mut SqliteConnection) -> (i64, i64) {
    sqlx::query_as("SELECT block_num, cycle FROM programs WHERE id = 'p'")
        .fetch_one(conn)
        .await
        .unwrap()
}

#[tokio::test]
async fn historical_006_preserves_ambiguous_history_and_current_progress() {
    let mut conn = five_blocks().await;
    migrator(&originals()[..15])
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    let before = block_numbers(&mut conn).await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(block_numbers(&mut conn).await, before);
    assert_eq!(position(&mut conn).await, (5, 0));
    let logged: (i64, i64, f64) = sqlx::query_as(
        "SELECT w.block_num, w.cycle, s.weight FROM workout_logs w
         JOIN set_logs s ON s.workout_log_id = w.id WHERE w.id = 'one'",
    )
    .fetch_one(&mut conn)
    .await
    .unwrap();
    assert_eq!(logged, (6, 0, 225.0));

    // The later workout-layout migration must still timestamp a previewed
    // session at its first completed set, not when it was previewed.
    sqlx::query(
        "INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed, logged_at)
         VALUES ('today','five','lift',0,250,3,1,'2001-05-02')",
    )
    .execute(&mut conn)
    .await
    .unwrap();
    let started: String = sqlx::query_scalar("SELECT started_at FROM workout_logs WHERE id = 'five'")
        .fetch_one(&mut conn)
        .await
        .unwrap();
    assert_eq!(started, "2001-05-02");
}

#[tokio::test]
async fn a_log_predating_the_advance_into_its_block_is_not_resumed() {
    let mut conn = five_blocks().await;
    migrator(&originals()[..15])
        .await
        .unwrap()
        .run_direct(&mut conn)
        .await
        .unwrap();
    sqlx::raw_sql(
        "UPDATE programs SET block_num = 6 WHERE id = 'p';
         INSERT INTO training_maxes (id, exercise_id, block_num, value, source)
           VALUES ('advanced','lift',6,285,'auto');",
    )
    .execute(&mut conn)
    .await
    .unwrap();
    let before = block_numbers(&mut conn).await;
    upgrade(&mut conn).await.unwrap();
    assert_eq!(position(&mut conn).await, (6, 1));
    assert_eq!(block_numbers(&mut conn).await, before);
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
