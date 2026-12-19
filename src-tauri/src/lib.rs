use tauri::Manager;
use tauri_plugin_sql::Builder as SqlBuilder;
mod migration_registry;
mod transactions;

#[tauri::command]
fn haptic_feedback(style: String) {
    let _ = style;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(transactions::Transactions::default())
        .plugin(tauri_plugin_log::Builder::default().build())
        .setup(|app| {
            let directory = app.path().app_config_dir()?;
            std::fs::create_dir_all(&directory)?;
            let migrations = tauri::async_runtime::block_on(migration_registry::prepare(
                &directory.join("forge.db"),
            ))?;
            app.handle().plugin(
                SqlBuilder::default()
                    .add_migrations("sqlite:forge.db", migrations)
                    .build(),
            )?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            haptic_feedback,
            transactions::transaction_begin,
            transactions::transaction_select,
            transactions::transaction_execute,
            transactions::transaction_commit,
            transactions::transaction_rollback,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
