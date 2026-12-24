use tauri::Manager;
use tauri_plugin_sql::Builder as SqlBuilder;
mod migration_registry;
mod transactions;

#[cfg(target_os = "ios")]
extern "C" {
    fn forge_impact(style: i32);
}

#[tauri::command]
fn haptic_feedback(style: String) -> Result<(), &'static str> {
    #[cfg(target_os = "ios")]
    {
        let impact = match style.as_str() {
            "light" => 0,
            "medium" => 1,
            "heavy" => 2,
            _ => return Err("Unknown impact style"),
        };
        // SAFETY: ios.m receives a validated UIKit style by value and
        // dispatches all feedback generator work to the main queue.
        unsafe { forge_impact(impact) };
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = style;
        Err("Haptic feedback requires iOS")
    }
}

#[tauri::command]
async fn share_export(filename: String, content: String) -> Result<(), String> {
    #[cfg(target_os = "ios")]
    {
        use std::ffi::{c_char, c_void, CStr, CString};
        use tokio::sync::oneshot;

        type Completion = oneshot::Sender<Result<(), String>>;
        extern "C" {
            fn forge_share(
                filename: *const c_char,
                data: *const u8,
                length: usize,
                context: *mut c_void,
                complete: extern "C" fn(*mut c_void, *const c_char),
            );
        }
        extern "C" fn finish(context: *mut c_void, error: *const c_char) {
            // UIKit calls back exactly once. Its UTF-8 message lives through this call.
            let sender = unsafe { Box::from_raw(context.cast::<Completion>()) };
            let result = if error.is_null() {
                Ok(())
            } else {
                Err(unsafe { CStr::from_ptr(error) }.to_string_lossy().into_owned())
            };
            let _ = sender.send(result);
        }

        if filename.contains('/') || !(filename.ends_with(".json") || filename.ends_with(".csv")) {
            return Err("Invalid export filename".into());
        }
        let name = CString::new(filename).map_err(|_| "Invalid export filename")?;
        let (tx, rx) = oneshot::channel::<Result<(), String>>();
        // forge_share writes the file synchronously; only the owned completion
        // sender crosses the dispatch to UIKit's main queue.
        unsafe {
            forge_share(
                name.as_ptr(),
                content.as_ptr(),
                content.len(),
                Box::into_raw(Box::new(tx)).cast(),
                finish,
            );
        }
        rx.await.map_err(|_| "Share sheet closed unexpectedly")?
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (filename, content);
        Err("Native file sharing requires iOS".into())
    }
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
            share_export,
            transactions::transaction_begin,
            transactions::transaction_select,
            transactions::transaction_execute,
            transactions::transaction_commit,
            transactions::transaction_rollback,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
