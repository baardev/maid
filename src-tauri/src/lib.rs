//! Maid desktop shell.
//!
//! The shell owns the native menu, file dialogs, PDF export, and OpenRouter.
//! The editor itself never imports Tauri; it receives menu actions through
//! the frontend HostBridge.

mod ai_log;
mod clipboard;
mod commands;
mod config;
mod launch;
mod menu;
mod state;

use state::{AppState, SharedState};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    config::load_env_file();
    let (cfg, yaml) = match config::load_config() {
        Ok(loaded) => loaded,
        Err(err) => {
            eprintln!("Maid config: {err}");
            std::process::exit(1);
        }
    };
    let themes = config::theme_groups(&config::theme_dirs(&cfg.theme_dir));
    let active_theme = themes
        .iter()
        .flatten()
        .find(|name| {
            *name == &cfg.default_theme || name.trim_end_matches(".css") == cfg.default_theme
        })
        .cloned();
    let (launch_file, launch_error) = match launch::from_args(std::env::args()) {
        Ok(path) => (path, None),
        Err(err) => (None, Some(err)),
    };
    let app_state = SharedState::new(AppState {
        config: cfg,
        config_yaml: yaml,
        recent: config::load_recent(),
        themes,
        active_theme,
        launch_file,
        launch_error,
        launch_pending: true,
        spell_enabled: true,
        maid_prompt_enabled: false,
        comments_visible: true,
        auto_reload: false,
    });

    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    // A second window sets MAID_NEW_INSTANCE and skips the single-instance lock.
    let builder = if std::env::var("MAID_NEW_INSTANCE").ok().as_deref() == Some("1") {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            menu::focus(&app);
            match launch::from_args(args) {
                Ok(Some(path)) => menu::open_external(&app, path),
                Ok(None) => {}
                Err(err) => menu::open_external_error(&app, err),
            }
        }))
    };
    builder
        .manage(app_state)
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))?;
                window.set_icon(icon)?;
            }
            menu::install(app.handle())?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            menu::handle(app, &event.id().0);
        })
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::write_file,
            commands::open_file_dialog,
            commands::save_file_dialog,
            commands::get_recent_files,
            commands::push_recent_file,
            commands::export_pdf,
            commands::export_html,
            commands::export_docx,
            commands::export_odt,
            commands::load_config,
            commands::save_config,
            commands::list_themes,
            commands::read_theme,
            commands::get_app_config,
            commands::read_ai_log,
            commands::read_vite_log,
            commands::ai_run,
            commands::set_window_title,
            commands::restart_app,
            commands::take_launch_file,
            commands::write_clipboard,
            commands::paste_clipboard_image,
            commands::focus_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Maid");
}
