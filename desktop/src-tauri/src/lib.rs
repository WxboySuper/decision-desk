use std::sync::Mutex;

use serde::Serialize;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_updater::UpdaterExt;

mod window_state;

/// Links delivered before the frontend is ready (or while it is reloading) wait here until drained.
#[derive(Default)]
struct PendingDeepLinks(Mutex<Vec<String>>);

/// Result of one updater check. `version` is None when the channel has no newer release.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCheck {
    current_version: String,
    version: Option<String>,
    notes: Option<String>,
    date: Option<String>,
}

/// Checks one updater manifest endpoint selected by the frontend for the Stable or Dev channel.
#[tauri::command]
async fn desktop_check_update(app: tauri::AppHandle, endpoint: String) -> Result<UpdateCheck, String> {
    let url = url::Url::parse(&endpoint).map_err(|error| error.to_string())?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())?;
    let current_version = app.package_info().version.to_string();
    let update = updater.check().await.map_err(|error| error.to_string())?;
    Ok(match update {
        Some(update) => UpdateCheck {
            current_version,
            version: Some(update.version.clone()),
            notes: update.body.clone(),
            date: update.date.map(|date| date.to_string()),
        },
        None => UpdateCheck {
            current_version,
            version: None,
            notes: None,
            date: None,
        },
    })
}

/// Downloads and installs the update from the selected channel endpoint, then relaunches.
#[tauri::command]
async fn desktop_install_update(app: tauri::AppHandle, endpoint: String) -> Result<(), String> {
    let url = url::Url::parse(&endpoint).map_err(|error| error.to_string())?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?
        .build()
        .map_err(|error| error.to_string())?;
    let update = updater
        .check()
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "No update is available.".to_string())?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| error.to_string())?;
    // Windows NSIS restarts the app itself after installing. On other targets relaunch explicitly.
    app.restart();
}

/// Whether the window that invoked this command is currently fullscreen.
#[tauri::command]
fn desktop_is_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    window.is_fullscreen().map_err(|error| error.to_string())
}

/// Toggle fullscreen for the window that invoked this command (the frontend calls this from F11
/// and from the Desktop settings panel).
#[tauri::command]
fn desktop_toggle_fullscreen(window: tauri::WebviewWindow) -> Result<bool, String> {
    let next = !window.is_fullscreen().map_err(|error| error.to_string())?;
    window.set_fullscreen(next).map_err(|error| error.to_string())?;
    Ok(next)
}

/// Set fullscreen for the window that invoked this command, returning the resulting state.
#[tauri::command]
fn desktop_set_fullscreen(window: tauri::WebviewWindow, fullscreen: bool) -> Result<bool, String> {
    window
        .set_fullscreen(fullscreen)
        .map_err(|error| error.to_string())?;
    Ok(fullscreen)
}

/// The clean on-air output window: a second native window showing only the broadcast picture.
#[tauri::command]
async fn open_broadcast_output(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("broadcast-output") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(
        &app,
        "broadcast-output",
        WebviewUrl::App("index.html?output=1".into()),
    )
    .title("Decision Desk - Broadcast Output")
    .inner_size(1280.0, 720.0)
    .min_inner_size(640.0, 360.0)
    .resizable(true)
    .build()
    .map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

/// Only our own website may be opened from the app (sign-in, terms, privacy).
fn is_site_url(url: &url::Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("decision-desk-simulator.alex-miller-6464.workers.dev")
        && url.port().is_none()
}

/// Opens a page of the website in the system default browser; sign-in never runs inside the app.
#[tauri::command]
fn desktop_open_external(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|error| error.to_string())?;
    if !is_site_url(&parsed) {
        return Err("Address not allowed.".into());
    }
    tauri_plugin_opener::open_url(parsed.as_str(), None::<&str>).map_err(|error| error.to_string())
}

/// Returns and clears the deep-link URLs received since the frontend last asked. The frontend
/// validates them before navigating inside the app; raw invite links are never logged.
#[tauri::command]
fn desktop_take_deep_links(state: State<'_, PendingDeepLinks>) -> Vec<String> {
    match state.0.lock() {
        Ok(mut pending) => std::mem::take(&mut *pending),
        Err(_) => Vec::new(),
    }
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn queue_deep_links(app: &tauri::AppHandle, urls: Vec<url::Url>) {
    if urls.is_empty() {
        return;
    }
    if let Ok(mut pending) = app.state::<PendingDeepLinks>().0.lock() {
        pending.extend(urls.into_iter().map(|url| url.to_string()));
    }
    focus_main_window(app);
    let _ = app.emit_to("main", "desktop://deep-links", ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Single instance must be registered first.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        focus_main_window(app);
    }));
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_filename(window_state::WINDOW_STATE_FILENAME)
                .with_denylist(&["broadcast-output"])
                .with_state_flags(window_state::state_flags())
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(PendingDeepLinks::default())
        .invoke_handler(tauri::generate_handler![
            open_broadcast_output,
            desktop_open_external,
            desktop_check_update,
            desktop_install_update,
            desktop_take_deep_links,
            desktop_is_fullscreen,
            desktop_toggle_fullscreen,
            desktop_set_fullscreen
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window_state::apply_primary_fallback(&window);
                let _ = window.show();
                let _ = window.set_focus();
            }
            use tauri_plugin_deep_link::DeepLinkExt;
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                if let Ok(mut pending) = app.state::<PendingDeepLinks>().0.lock() {
                    pending.extend(urls.into_iter().map(|url| url.to_string()));
                }
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                queue_deep_links(&handle, event.urls());
            });
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            if let Err(error) = app.deep_link().register_all() {
                eprintln!("[desktop] deep-link registration failed: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(output) = window.get_webview_window("broadcast-output") {
                    let _ = output.close();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Decision Desk");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_website_can_be_opened() {
        let ok = |u: &str| is_site_url(&url::Url::parse(u).unwrap());
        assert!(ok("https://decision-desk-simulator.alex-miller-6464.workers.dev/api/auth/login/google?app_state=x"));
        assert!(!ok("http://decision-desk-simulator.alex-miller-6464.workers.dev/"));
        assert!(!ok("https://decision-desk-simulator.alex-miller-6464.workers.dev.evil.example/"));
        assert!(!ok("file:///C:/Windows/System32/calc.exe"));
    }
}
