use tauri::Manager;
use tauri_plugin_sql::Builder as SqlBuilder;
mod migration_registry;
mod transactions;

#[cfg(target_os = "ios")]
extern "C" {
    fn forge_impact(style: i32);
}

fn impact_style(style: &str) -> Result<i32, &'static str> {
    match style {
        "light" => Ok(0),
        "medium" => Ok(1),
        "heavy" => Ok(2),
        _ => Err("Unknown impact style"),
    }
}

fn export_name(filename: &str) -> Result<std::ffi::CString, &'static str> {
    let (stem, extension) = filename.rsplit_once('.').ok_or("Invalid export filename")?;
    if stem.is_empty() || filename.contains(['/', '\\']) || !matches!(extension, "json" | "csv") {
        return Err("Invalid export filename");
    }
    std::ffi::CString::new(filename).map_err(|_| "Invalid export filename")
}

#[tauri::command]
fn haptic_feedback(style: String) -> Result<(), &'static str> {
    let impact = impact_style(&style)?;
    #[cfg(target_os = "ios")]
    {
        // SAFETY: ios.m receives a validated UIKit style by value and
        // dispatches all feedback generator work to the main queue.
        unsafe { forge_impact(impact) };
        Ok(())
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = impact;
        Err("Haptic feedback requires iOS")
    }
}

#[tauri::command]
async fn share_export(filename: String, content: String) -> Result<bool, String> {
    let name = export_name(&filename)?;
    #[cfg(target_os = "ios")]
    {
        use std::ffi::{c_char, c_void, CStr};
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
            // SAFETY: ForgeShare owns the raw sender and consumes it once,
            // including on teardown. The error string lives through this call.
            let sender = unsafe { Box::from_raw(context.cast::<Completion>()) };
            let result = if error.is_null() {
                Ok(())
            } else {
                Err(unsafe { CStr::from_ptr(error) }.to_string_lossy().into_owned())
            };
            let _ = sender.send(result);
        }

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
        rx.await.map_err(|_| "Share sheet closed unexpectedly")??;
        Ok(true)
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (name, content);
        Ok(false) // Web Share or download instead of UIKit.
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_export_filenames_are_accepted() {
        for invalid in [
            "../history.csv",
            "a/b.json",
            "a\\b.csv",
            "a\0.csv",
            "a.pdf",
            ".json",
        ] {
            assert!(export_name(invalid).is_err());
        }
        for valid in ["forge-history.csv", "backup-2026-01-01.json"] {
            assert_eq!(export_name(valid).unwrap().to_bytes(), valid.as_bytes());
        }
    }

    #[test]
    fn haptics_use_only_supported_impact_styles() {
        assert_eq!(impact_style("light"), Ok(0));
        assert_eq!(impact_style("medium"), Ok(1));
        assert_eq!(impact_style("heavy"), Ok(2));
        assert!(impact_style("unknown").is_err());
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
