//! Released SQL is immutable, including whitespace/comments (SQLx hashes bytes).
//! Only 011/012 have two explicitly recognized histories. Never rewrite the
//! migration ledger or disable SQLx's checksum/dirty/missing-version checks.
use sqlx::{
    error::BoxDynError,
    migrate::{MigrateError, Migration as SqlxMigration, MigrationSource, MigrationType, Migrator},
    sqlite::SqliteConnectOptions,
    Connection, SqliteConnection,
};
use std::{collections::HashMap, future::Future, path::Path, pin::Pin};
use tauri_plugin_sql::{Migration, MigrationKind};

// Explicit registry: do not directory-scan the SQL files, as 011/012 each have
// two variants with the same version. Both variants must stay byte-for-byte
// immutable after release; future changes belong in new numbered migrations.
fn originals() -> Vec<Migration> {
    macro_rules! migration {
        ($version:literal, $description:literal, $file:literal) => {
            Migration {
                version: $version,
                description: $description,
                sql: include_str!(concat!("../migrations/", $file)),
                kind: MigrationKind::Up,
            }
        };
    }
    vec![
        migration!(1, "create_initial_tables", "001_initial_schema.sql"),
        migration!(2, "security_hardening", "002_security_hardening.sql"),
        migration!(3, "body_weight_log", "003_body_weight_log.sql"),
        migration!(
            4,
            "fix_deload_percentages",
            "004_fix_deload_percentages.sql"
        ),
        migration!(5, "fix_wave_percentages", "005_fix_wave_percentages.sql"),
        migration!(
            6,
            "renumber_post_import_blocks",
            "006_renumber_post_import_blocks.sql"
        ),
        migration!(7, "tune_top_set_reps", "007_tune_top_set_reps.sql"),
        migration!(8, "archive_exercises", "008_archive_exercises.sql"),
        migration!(9, "revise_wave_plan", "009_revise_wave_plan.sql"),
        migration!(
            10,
            "complete_box_jump_pairing",
            "010_complete_box_jump_pairing.sql"
        ),
        migration!(
            11,
            "knee_resilience_revision",
            "011_knee_resilience_revision.sql"
        ),
        migration!(12, "add_landmine_press", "012_add_landmine_press.sql"),
        migration!(13, "revise_biceps_work", "013_revise_biceps_work.sql"),
        migration!(14, "add_block_cycle", "014_add_block_cycle.sql"),
        migration!(
            15,
            "normalize_active_exercise_indices",
            "015_normalize_active_exercise_indices.sql"
        ),
    ]
}

fn sqlx_migration(migration: &Migration) -> SqlxMigration {
    // Exactly the conversion used by tauri-plugin-sql's MigrationList.
    SqlxMigration::new(
        migration.version,
        migration.description.into(),
        MigrationType::ReversibleUp,
        migration.sql.into(),
        false,
    )
}

#[derive(Debug)]
struct RegistrySource(Vec<SqlxMigration>);

impl MigrationSource<'static> for RegistrySource {
    fn resolve(
        self,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<SqlxMigration>, BoxDynError>> + Send>> {
        Box::pin(async move { Ok(self.0) })
    }
}

async fn migrator(migrations: &[Migration]) -> Result<Migrator, MigrateError> {
    Migrator::new(RegistrySource(
        migrations.iter().map(sqlx_migration).collect(),
    ))
    .await
}

async fn select_registry(conn: &mut SqliteConnection) -> Result<Vec<Migration>, sqlx::Error> {
    let exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)",
    )
    .bind("_sqlx_migrations")
    .fetch_one(&mut *conn)
    .await?;
    let applied: HashMap<i64, Vec<u8>> = if exists {
        sqlx::query_as::<_, (i64, Vec<u8>)>(
            "SELECT version, checksum FROM _sqlx_migrations WHERE version IN (?, ?)",
        )
        .bind(11_i64)
        .bind(12_i64)
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .collect()
    } else {
        HashMap::new()
    };

    let mut migrations = originals();
    for migration in &mut migrations {
        let fixed = match migration.version {
            11 => include_str!("../migrations/011_knee_resilience_revision_fixed.sql"),
            12 => include_str!("../migrations/012_add_landmine_press_fixed.sql"),
            _ => continue,
        };
        let original = migration.sql;
        let original_checksum = sqlx_migration(migration).checksum;
        migration.sql = fixed;
        if let Some(checksum) = applied.get(&migration.version) {
            if checksum.as_slice() == original_checksum.as_ref() {
                migration.sql = original;
            } else if checksum.as_slice() != sqlx_migration(migration).checksum.as_ref() {
                // Unknown history is NOT blessed. Supply the immutable original
                // so the real Migrator emits VersionMismatch for this version.
                migration.sql = original;
            }
        }
    }
    Ok(migrations)
}

/// Called before installing the plugin. Uses the same app_config_dir/forge.db
/// path as plugin-sql 2.3.2; the caller creates the app config directory.
pub async fn prepare(path: &Path) -> Result<Vec<Migration>, Box<dyn std::error::Error>> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true);
    let mut conn = SqliteConnection::connect_with(&options).await?;
    let migrations = select_registry(&mut conn).await?;
    // Validate and migrate before exposing plugin commands. plugin-sql removes
    // its migration list before running it: after a failed load, a retry could
    // otherwise skip validation. Startup fails closed on every SQLx error.
    migrator(&migrations).await?.run_direct(&mut conn).await?;
    conn.close().await?;
    Ok(migrations)
}

#[cfg(test)]
#[path = "migration_registry_tests.rs"]
mod tests;
