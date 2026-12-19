//! Transactions own a checked-out plugin connection until commit/rollback/drop.
//! No BEGIN/COMMIT is ever sent through the plugin's pooled query interface.
use serde_json::{Map, Value};
use sqlx::{Column, Row, Sqlite, SqlitePool, Transaction, TypeInfo, ValueRef};
use std::{sync::Arc, time::Duration};
use tauri_plugin_sql::{DbInstances, DbPool};
use tokio::{
    sync::{Mutex, OwnedMutexGuard},
    time::{timeout, timeout_at, Instant},
};
use uuid::Uuid;

const LIFETIME: Duration = Duration::from_secs(60);

struct Active {
    token: String,
    tx: Transaction<'static, Sqlite>,
    deadline: Instant,
    // Retained until SQLx queues rollback or finishes commit.
    _gate: OwnedMutexGuard<()>,
}

#[derive(Clone, Default)]
pub struct Transactions {
    active: Arc<Mutex<Option<Active>>>,
    gate: Arc<Mutex<()>>,
}

impl Transactions {
    async fn begin(&self, pool: &SqlitePool, lifetime: Duration) -> Result<String, String> {
        let gate = timeout(
            LIFETIME + Duration::from_secs(5),
            self.gate.clone().lock_owned(),
        )
        .await
        .map_err(|_| "Timed out waiting for transaction".to_string())?;
        // Reserve SQLite's writer before callback reads, avoiding read-to-write
        // upgrade races with callers that still write through the plugin directly.
        let tx = timeout(LIFETIME, pool.begin_with("BEGIN IMMEDIATE"))
            .await
            .map_err(|_| "Timed out beginning transaction".to_string())?
            .map_err(|e| e.to_string())?;
        let token = Uuid::new_v4().to_string();
        let deadline = Instant::now() + lifetime;
        *self.active.lock().await = Some(Active {
            token: token.clone(),
            tx,
            deadline,
            _gate: gate,
        });
        let state = self.clone();
        let expired_token = token.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep_until(deadline).await;
            // Also handles a WebView reload that never sends rollback.
            let _ = state.finish(&expired_token, false).await;
        });
        Ok(token)
    }

    async fn run(
        &self,
        token: &str,
        sql: &str,
        values: Vec<Value>,
        select: bool,
    ) -> Result<Value, String> {
        let mut slot = self.active.lock().await;
        let active = slot
            .as_mut()
            .filter(|a| a.token == token)
            .ok_or_else(|| "Transaction is closed or expired".to_string())?;
        let result = timeout_at(active.deadline, async {
            validate_sql(sql)?;
            let mut query = sqlx::query(sql);
            for value in values {
                query = match value {
                    Value::Null => query.bind(None::<String>),
                    Value::String(s) => query.bind(s),
                    Value::Bool(b) => query.bind(b),
                    Value::Number(n) => {
                        if let Some(i) = n.as_i64() { query.bind(i) }
                        else { query.bind(n.as_f64().ok_or("Invalid numeric binding")?) }
                    }
                    other => query.bind(other),
                };
            }
            if select {
                let rows = query.fetch_all(&mut *active.tx).await.map_err(|e| e.to_string())?;
                let mut output = Vec::with_capacity(rows.len());
                for row in rows {
                    let mut object = Map::new();
                    for (i, col) in row.columns().iter().enumerate() {
                        let raw = row.try_get_raw(i).map_err(|e| e.to_string())?;
                        let value = if raw.is_null() { Value::Null } else {
                            match raw.type_info().name() {
                                "INTEGER" => Value::from(row.try_get::<i64, _>(i).map_err(|e| e.to_string())?),
                                "REAL" => Value::from(row.try_get::<f64, _>(i).map_err(|e| e.to_string())?),
                                "BOOLEAN" => Value::from(row.try_get::<bool, _>(i).map_err(|e| e.to_string())?),
                                "BLOB" => Value::from(row.try_get::<Vec<u8>, _>(i).map_err(|e| e.to_string())?),
                                "TEXT" => Value::from(row.try_get::<String, _>(i).map_err(|e| e.to_string())?),
                                kind => return Err(format!("Unsupported SQLite result type: {kind}")),
                            }
                        };
                        object.insert(col.name().to_string(), value);
                    }
                    output.push(Value::Object(object));
                }
                Ok(Value::Array(output))
            } else {
                let result = query.execute(&mut *active.tx).await.map_err(|e| e.to_string())?;
                Ok(serde_json::json!({ "rowsAffected": result.rows_affected(), "lastInsertId": result.last_insert_rowid() }))
            }
        }).await.unwrap_or_else(|_| Err("Transaction expired".into()));
        if result.is_err() {
            // Drop queues rollback even for cancellation/SQLite errors. The pool
            // cannot lend this connection until that rollback is processed.
            drop(slot.take());
        }
        result
    }

    async fn finish(&self, token: &str, commit: bool) -> Result<(), String> {
        let mut slot = self.active.lock().await;
        if !slot.as_ref().is_some_and(|a| a.token == token) {
            return if commit {
                Err("Transaction is closed or expired".into())
            } else {
                Ok(())
            };
        }
        let active = slot.take().unwrap();
        let Active {
            tx,
            deadline,
            _gate,
            ..
        } = active;
        if commit && Instant::now() < deadline {
            // SQLx Transaction::commit leaves open=true on failure; its Drop
            // implementation queues ROLLBACK, including deferred FK failures.
            timeout_at(deadline, tx.commit())
                .await
                .map_err(|_| "Transaction expired during commit".to_string())?
                .map_err(|e| e.to_string())
        } else {
            // Drop rollback is nonblocking and cancellation-safe.
            drop(tx);
            if commit {
                Err("Transaction expired".into())
            } else {
                Ok(())
            }
        }
    }
}

// Only application DML/queries, one statement per call. Scan quoting/comments
// so a semicolon in a bound literal or SQL string is not mistaken for a boundary.
fn validate_sql(sql: &str) -> Result<(), String> {
    let bytes = sql.as_bytes();
    let mut i = 0;
    let mut first = true;
    let mut ended = false;
    while i < bytes.len() {
        let c = bytes[i];
        if c.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if bytes[i..].starts_with(b"--") {
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if bytes[i..].starts_with(b"/*") {
            i += 2;
            while i + 1 < bytes.len() && !bytes[i..].starts_with(b"*/") {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        if ended {
            return Err("Only one SQL statement is allowed per transaction call".into());
        }
        if first {
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
                i += 1;
            }
            if !matches!(
                sql[start..i].to_ascii_uppercase().as_str(),
                "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "REPLACE" | "WITH"
            ) {
                return Err(
                    "Transactions support SELECT/INSERT/UPDATE/DELETE/REPLACE/WITH only".into(),
                );
            }
            first = false;
            continue;
        }
        if matches!(c, b'\'' | b'"' | b'`' | b'[') {
            let end = if c == b'[' { b']' } else { c };
            i += 1;
            while i < bytes.len() {
                if bytes[i] == end {
                    i += 1;
                    if c != b'[' && i < bytes.len() && bytes[i] == end {
                        i += 1;
                        continue;
                    }
                    break;
                }
                i += 1;
            }
            continue;
        }
        if c == b';' {
            ended = true;
        }
        i += 1;
    }
    if first {
        Err("Empty transaction query".into())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub async fn transaction_begin(
    instances: tauri::State<'_, DbInstances>,
    state: tauri::State<'_, Transactions>,
) -> Result<String, String> {
    let pool = {
        let instances = instances.0.read().await;
        let Some(DbPool::Sqlite(pool)) = instances.get("sqlite:forge.db") else {
            return Err("Call getDb() to load the database and migrations first".into());
        };
        pool.clone()
    };
    state.begin(&pool, LIFETIME).await
}

#[tauri::command]
pub async fn transaction_select(
    state: tauri::State<'_, Transactions>,
    token: String,
    query: String,
    bind_values: Vec<Value>,
) -> Result<Value, String> {
    state.run(&token, &query, bind_values, true).await
}

#[tauri::command]
pub async fn transaction_execute(
    state: tauri::State<'_, Transactions>,
    token: String,
    query: String,
    bind_values: Vec<Value>,
) -> Result<Value, String> {
    state.run(&token, &query, bind_values, false).await
}

#[tauri::command]
pub async fn transaction_commit(
    state: tauri::State<'_, Transactions>,
    token: String,
) -> Result<(), String> {
    state.finish(&token, true).await
}

#[tauri::command]
pub async fn transaction_rollback(
    state: tauri::State<'_, Transactions>,
    token: String,
) -> Result<(), String> {
    state.finish(&token, false).await
}

#[cfg(test)]
#[path = "transactions_tests.rs"]
mod tests;
