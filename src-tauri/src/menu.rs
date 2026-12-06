use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::config::{self, save_recent};
use crate::state::SharedState;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct MenuAction {
    id: String,
    path: Option<String>,
    content: Option<String>,
    css: Option<String>,
}

pub fn install(app: &AppHandle) -> Result<(), String> {
    let menu = build(app)?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn handle(app: &AppHandle, id: &str) {
    if id == "file-new-window" {
        if let Err(err) = spawn_new_window() {
            emit_error(app, err);
        }
        return;
    }
    if id == "file-auto-reload" {
        let enabled = {
            let state = app.state::<SharedState>();
            let mut guard = state.lock().expect("state");
            guard.auto_reload = !guard.auto_reload;
            guard.auto_reload
        };
        let _ = install(app);
        emit(
            app,
            MenuAction {
                id: "file-auto-reload".into(),
                path: None,
                content: Some(if enabled { "1".into() } else { "0".into() }),
                css: None,
            },
        );
        return;
    }
    if id == "file-open" {
        let app = app.clone();
        crate::commands::with_open_filters(app.dialog().file().set_title("Open")).pick_file(
            move |file| {
                if let Some(path) = file_path(file) {
                    open_path(&app, path);
                }
            },
        );
        return;
    }
    if id == "help-docs" {
        open_docs(app);
        return;
    }
    if id == "help-restart" {
        emit(
            app,
            MenuAction {
                id: "help-restart".into(),
                path: None,
                content: None,
                css: None,
            },
        );
        return;
    }
    if id == "help-about" {
        show_about(app);
        return;
    }
    if id == "ai-include-maid" {
        {
            let state = app.state::<SharedState>();
            let mut guard = state.lock().expect("state");
            guard.maid_prompt_enabled = !guard.maid_prompt_enabled;
        }
        let _ = install(app);
        return;
    }
    if id == "view-comments" {
        let enabled = {
            let state = app.state::<SharedState>();
            let mut guard = state.lock().expect("state");
            guard.comments_visible = !guard.comments_visible;
            guard.comments_visible
        };
        let _ = install(app);
        emit(
            app,
            MenuAction {
                id: "view-comments".into(),
                path: None,
                content: Some(if enabled { "1".into() } else { "0".into() }),
                css: None,
            },
        );
        return;
    }
    if id == "para-comment" {
        {
            let state = app.state::<SharedState>();
            let mut guard = state.lock().expect("state");
            guard.comments_visible = true;
        }
        let _ = install(app);
    }
    if id == "view-spell-check" {
        let enabled = {
            let state = app.state::<SharedState>();
            let mut guard = state.lock().expect("state");
            guard.spell_enabled = !guard.spell_enabled;
            guard.spell_enabled
        };
        let _ = install(app);
        emit(
            app,
            MenuAction {
                id: "view-spell-check".into(),
                path: None,
                content: Some(if enabled { "1".into() } else { "0".into() }),
                css: None,
            },
        );
        return;
    }
    if let Some(index) = id.strip_prefix("recent-") {
        if let Ok(index) = index.parse::<usize>() {
            let path = {
                let state = app.state::<SharedState>();
                let guard = state.lock().expect("state");
                guard.recent.get(index).cloned()
            };
            if let Some(path) = path {
                open_path(app, path);
            }
        }
        return;
    }
    if let Some(index) = id.strip_prefix("theme-") {
        if let Ok(index) = index.parse::<usize>() {
            apply_theme(app, index);
        }
        return;
    }
    let content = if id == "edit-paste" {
        Some(crate::clipboard::read_text())
    } else {
        None
    };
    emit(
        app,
        MenuAction {
            id: id.to_string(),
            path: None,
            content,
            css: None,
        },
    );
}

pub(crate) fn focus(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Open a path from the command line or a second launch.
///
/// Before the editor is listening, the path is kept for `take_launch_file`.
/// After that, it is sent as a normal `file-opened` menu action.
pub(crate) fn open_external(app: &AppHandle, path: PathBuf) {
    let pending = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        guard.launch_pending
    };
    if pending {
        let state = app.state::<SharedState>();
        let mut guard = state.lock().expect("state");
        guard.launch_file = Some(path);
        guard.launch_error = None;
        return;
    }
    open_path(app, path);
}

pub(crate) fn open_external_error(app: &AppHandle, message: String) {
    let pending = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        guard.launch_pending
    };
    if pending {
        let state = app.state::<SharedState>();
        let mut guard = state.lock().expect("state");
        guard.launch_file = None;
        guard.launch_error = Some(message);
        return;
    }
    emit_error(app, message);
}

fn open_path(app: &AppHandle, path: PathBuf) {
    match fs::read_to_string(&path) {
        Ok(content) => {
            remember(app, &path);
            emit(
                app,
                MenuAction {
                    id: "file-opened".into(),
                    path: Some(path.display().to_string()),
                    content: Some(content),
                    css: None,
                },
            );
        }
        Err(err) => emit_error(app, format!("Could not open {}: {err}", path.display())),
    }
}

fn apply_theme(app: &AppHandle, index: usize) {
    let (name, css) = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        let Some(name) = guard.themes.iter().flatten().nth(index).cloned() else {
            return;
        };
        let dirs = config::theme_dirs(&guard.config.theme_dir);
        match config::resolve_theme_file(&dirs, &name) {
            Ok(path) => match fs::read_to_string(&path) {
                Ok(css) => (name, css),
                Err(err) => {
                    drop(guard);
                    emit_error(app, format!("Could not read theme: {err}"));
                    return;
                }
            },
            Err(err) => {
                drop(guard);
                emit_error(app, err);
                return;
            }
        }
    };
    {
        let state = app.state::<SharedState>();
        let mut guard = state.lock().expect("state");
        guard.active_theme = Some(name.clone());
    }
    let _ = install(app);
    emit(
        app,
        MenuAction {
            id: "theme-applied".into(),
            path: Some(name),
            content: None,
            css: Some(css),
        },
    );
}

pub fn remember(app: &AppHandle, path: &PathBuf) {
    {
        let state = app.state::<SharedState>();
        let mut guard = state.lock().expect("state");
        guard.recent.retain(|p| p != path);
        guard.recent.insert(0, path.clone());
        guard.recent.truncate(15);
        save_recent(&guard.recent);
    }
    let _ = install(app);
}

fn spawn_new_window() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|err| format!("Could not find Maid: {err}"))?;
    Command::new(exe)
        .env("MAID_NEW_INSTANCE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("Could not open a new window: {err}"))
}

fn emit_error(app: &AppHandle, message: String) {
    emit(
        app,
        MenuAction {
            id: "error".into(),
            path: None,
            content: Some(message),
            css: None,
        },
    );
}

fn emit(app: &AppHandle, action: MenuAction) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("menu-action", action);
    }
}

fn file_path(file: Option<tauri_plugin_dialog::FilePath>) -> Option<PathBuf> {
    file.and_then(|file| file.into_path().ok())
}

fn build(app: &AppHandle) -> Result<Menu<tauri::Wry>, String> {
    let (recent, themes, active, ai, default_model, auto_reload) = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        (
            guard.recent.clone(),
            guard.themes.clone(),
            guard.active_theme.clone(),
            guard.config.ai_commands.clone(),
            guard.config.openrouter.default_primary_model.clone(),
            guard.auto_reload,
        )
    };

    let recent_menu = recent_menu(app, &recent)?;
    let new_item = item(app, "file-new", "New", Some("CmdOrCtrl+N"))?;
    let new_window = item(app, "file-new-window", "New Window", Some("CmdOrCtrl+Shift+N"))?;
    let open_item = item(app, "file-open", "Open…", Some("CmdOrCtrl+O"))?;
    let save_item = item(app, "file-save", "Save", Some("CmdOrCtrl+S"))?;
    let save_as = item(app, "file-save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?;
    let auto_reload_item = CheckMenuItem::with_id(
        app,
        "file-auto-reload",
        "Auto-Reload",
        true,
        auto_reload,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let export_html = item(app, "file-export-html", "Export to HTML…", None)?;
    let export_pdf = item(app, "file-export-pdf", "Export to PDF…", None)?;
    let export_docx = item(app, "file-export-docx", "Export to Word…", None)?;
    let export_odt = item(app, "file-export-odt", "Export to ODT…", None)?;
    let edit_config = item(app, "file-edit-config", "Edit config.yaml…", None)?;
    let ai_log = item(app, "file-ai-log", "View AI Log…", None)?;
    let vite_log = item(app, "file-vite-log", "View Vite Log…", None)?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep3 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit = PredefinedMenuItem::quit(app, Some("Exit")).map_err(|e| e.to_string())?;
    let file = Submenu::with_items(
        app,
        "&File",
        true,
        &[
            &new_item,
            &new_window,
            &open_item,
            &recent_menu,
            &sep,
            &save_item,
            &save_as,
            &auto_reload_item,
            &export_html,
            &export_pdf,
            &export_docx,
            &export_odt,
            &sep2,
            &edit_config,
            &ai_log,
            &vite_log,
            &sep3,
            &quit,
        ],
    )
    .map_err(|e| e.to_string())?;

    let undo = item(app, "edit-undo", "Undo", Some("CmdOrCtrl+Z"))?;
    let redo = item(app, "edit-redo", "Redo", Some("CmdOrCtrl+Shift+Z"))?;
    let cut = item(app, "edit-cut", "Cut", Some("CmdOrCtrl+X"))?;
    let copy = item(app, "edit-copy", "Copy", Some("CmdOrCtrl+C"))?;
    let paste = item(app, "edit-paste", "Paste", Some("CmdOrCtrl+V"))?;
    let paste_md = item(app, "edit-paste-image-md", "Paste Image as Markdown", None)?;
    let paste_html = item(app, "edit-paste-image-html", "Paste Image as HTML", None)?;
    let select_all = item(app, "edit-select-all", "Select All", Some("CmdOrCtrl+A"))?;
    let find = item(app, "edit-find", "Find and Replace…", Some("CmdOrCtrl+F"))?;
    let source = item(app, "edit-source", "Markdown Source", Some("CmdOrCtrl+/"))?;
    let sep_e = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep_e2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let edit = Submenu::with_items(
        app,
        "&Edit",
        true,
        &[
            &undo,
            &redo,
            &sep_e,
            &cut,
            &copy,
            &paste,
            &paste_md,
            &paste_html,
            &sep_e2,
            &select_all,
            &find,
            &source,
        ],
    )
    .map_err(|e| e.to_string())?;

    let paragraph = paragraph_menu(app)?;
    let format = format_menu(app)?;
    let view = view_menu(app)?;
    let theme = theme_menu(app, &themes, active.as_deref())?;
    let ai_menu = ai_menu(app, &ai, &default_model)?;
    let help = help_menu(app)?;

    Menu::with_items(
        app,
        &[&file, &edit, &paragraph, &format, &view, &theme, &ai_menu, &help],
    )
        .map_err(|e| e.to_string())
}

fn item(
    app: &AppHandle,
    id: &str,
    text: &str,
    accelerator: Option<&str>,
) -> Result<MenuItem<tauri::Wry>, String> {
    MenuItem::with_id(app, id, text, true, accelerator).map_err(|e| e.to_string())
}

fn recent_menu(app: &AppHandle, recent: &[PathBuf]) -> Result<Submenu<tauri::Wry>, String> {
    if recent.is_empty() {
        let empty = MenuItem::with_id(app, "recent-empty", "No recent files", false, None::<&str>)
            .map_err(|e| e.to_string())?;
        return Submenu::with_items(app, "Open Recent", true, &[&empty]).map_err(|e| e.to_string());
    }
    let mut items = Vec::new();
    for (index, path) in recent.iter().enumerate() {
        let label = path.display().to_string();
        items.push(
            MenuItem::with_id(app, format!("recent-{index}"), label, true, None::<&str>)
                .map_err(|e| e.to_string())?,
        );
    }
    let refs = items
        .iter()
        .map(|item| item as &dyn IsMenuItem<_>)
        .collect::<Vec<_>>();
    Submenu::with_items(app, "Open Recent", true, &refs).map_err(|e| e.to_string())
}

fn theme_menu(
    app: &AppHandle,
    groups: &[Vec<String>],
    active: Option<&str>,
) -> Result<Submenu<tauri::Wry>, String> {
    if groups.iter().all(|group| group.is_empty()) {
        let empty = MenuItem::with_id(app, "theme-empty", "No CSS themes found", false, None::<&str>)
            .map_err(|e| e.to_string())?;
        return Submenu::with_items(app, "&Theme", true, &[&empty]).map_err(|e| e.to_string());
    }
    // One list in folder order, with a separator between folders. The menu id
    // counts every theme from the top, and `apply_theme` flattens the groups
    // with the same counting.
    let mut items: Vec<Box<dyn IsMenuItem<_>>> = Vec::new();
    let mut index = 0;
    for (group_index, group) in groups.iter().enumerate() {
        if group_index > 0 {
            let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
            items.push(Box::new(sep));
        }
        for name in group {
            let checked = active == Some(name.as_str());
            let item = CheckMenuItem::with_id(
                app,
                format!("theme-{index}"),
                name,
                true,
                checked,
                None::<&str>,
            )
            .map_err(|e| e.to_string())?;
            items.push(Box::new(item));
            index += 1;
        }
    }
    let refs = items
        .iter()
        .map(|item| item.as_ref() as &dyn IsMenuItem<_>)
        .collect::<Vec<_>>();
    Submenu::with_items(app, "&Theme", true, &refs).map_err(|e| e.to_string())
}

fn ai_menu(
    app: &AppHandle,
    commands: &[crate::config::AiCommand],
    default_model: &str,
) -> Result<Submenu<tauri::Wry>, String> {
    let include_maid = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        guard.maid_prompt_enabled
    };
    let include = CheckMenuItem::with_id(
        app,
        "ai-include-maid",
        "Include .maid file",
        true,
        include_maid,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let custom_sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    // Opens a window for a one-off prompt. It runs on the primary model.
    let custom = MenuItem::with_id(
        app,
        "ai-custom-prompt",
        config::ai_menu_label("Custom…", default_model),
        true,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;

    if commands.is_empty() {
        let empty = MenuItem::with_id(app, "ai-empty", "No AI commands configured", false, None::<&str>)
            .map_err(|e| e.to_string())?;
        return Submenu::with_items(app, "&AI", true, &[&custom, &custom_sep, &empty, &sep, &include])
            .map_err(|e| e.to_string());
    }
    let mut items = Vec::new();
    for command in commands {
        let model = command
            .model
            .as_deref()
            .filter(|model| !model.is_empty())
            .unwrap_or(default_model);
        let text = config::ai_menu_label(&command.label, model);
        items.push(
            MenuItem::with_id(app, format!("ai-{}", command.id), text, true, None::<&str>)
                .map_err(|e| e.to_string())?,
        );
    }
    let mut refs: Vec<&dyn IsMenuItem<_>> = vec![&custom, &custom_sep];
    refs.extend(items.iter().map(|item| item as &dyn IsMenuItem<_>));
    refs.push(&sep);
    refs.push(&include);
    Submenu::with_items(app, "&AI", true, &refs).map_err(|e| e.to_string())
}

fn view_menu(app: &AppHandle) -> Result<Submenu<tauri::Wry>, String> {
    let (spell_enabled, comments_visible) = {
        let state = app.state::<SharedState>();
        let guard = state.lock().expect("state");
        (guard.spell_enabled, guard.comments_visible)
    };
    let zoom_in = item(app, "view-zoom-in", "Zoom In", Some("CmdOrCtrl+Alt+="))?;
    let zoom_out = item(app, "view-zoom-out", "Zoom Out", Some("CmdOrCtrl+Alt+-"))?;
    let spell = CheckMenuItem::with_id(
        app,
        "view-spell-check",
        "Spell Check",
        true,
        spell_enabled,
        None::<&str>,
    )
    .map_err(|e| e.to_string())?;
    let comments = CheckMenuItem::with_id(
        app,
        "view-comments",
        "Comments",
        true,
        comments_visible,
        Some("CmdOrCtrl+Alt+C"),
    )
    .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    Submenu::with_items(app, "&View", true, &[&zoom_in, &zoom_out, &sep, &spell, &comments])
        .map_err(|e| e.to_string())
}

fn help_menu(app: &AppHandle) -> Result<Submenu<tauri::Wry>, String> {
    let docs = item(app, "help-docs", "Documentation", Some("F1"))?;
    let restart = item(app, "help-restart", "Restart", None)?;
    let about = item(app, "help-about", "About", None)?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    Submenu::with_items(app, "&Help", true, &[&docs, &sep, &restart, &about])
        .map_err(|e| e.to_string())
}

fn show_about(app: &AppHandle) {
    let version = app.package_info().version.to_string();
    let author = env!("CARGO_PKG_AUTHORS");
    app.dialog()
        .message(format!("Version {version}\n{author}"))
        .title("About Maid")
        .show(|_| {});
}

fn docs_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("README.md")
}

fn open_docs(app: &AppHandle) {
    let path = docs_path();
    let path = fs::canonicalize(&path).unwrap_or(path);
    if !path.is_file() {
        emit_error(
            app,
            format!("Documentation not found at {}", path.display()),
        );
        return;
    }
    if let Err(err) = open_with_system(&path) {
        emit_error(app, err);
    }
}

fn open_with_system(path: &Path) -> Result<(), String> {
    let mut command = {
        #[cfg(target_os = "macos")]
        {
            let mut cmd = Command::new("open");
            cmd.arg(path);
            cmd
        }
        #[cfg(target_os = "windows")]
        {
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", "start", ""]);
            cmd.arg(path);
            cmd
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let mut cmd = Command::new("xdg-open");
            cmd.arg(path);
            cmd
        }
    };
    command
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open {}: {e}", path.display()))
}

fn paragraph_menu(app: &AppHandle) -> Result<Submenu<tauri::Wry>, String> {
    let h1 = item(app, "para-h1", "Heading 1", Some("CmdOrCtrl+1"))?;
    let h2 = item(app, "para-h2", "Heading 2", Some("CmdOrCtrl+2"))?;
    let h3 = item(app, "para-h3", "Heading 3", Some("CmdOrCtrl+3"))?;
    let h4 = item(app, "para-h4", "Heading 4", Some("CmdOrCtrl+4"))?;
    let h5 = item(app, "para-h5", "Heading 5", Some("CmdOrCtrl+5"))?;
    let h6 = item(app, "para-h6", "Heading 6", Some("CmdOrCtrl+6"))?;
    let normal = item(app, "para-p", "Normal Paragraph", Some("CmdOrCtrl+0"))?;
    let ul = item(app, "para-ul", "Bulleted List", None)?;
    let ol = item(app, "para-ol", "Numbered List", None)?;
    let task = item(app, "para-task", "Task List", None)?;
    let quote = item(app, "para-quote", "Blockquote", None)?;
    let comment = item(app, "para-comment", "Comment", Some("CmdOrCtrl+Alt+X"))?;
    let delete_comment = item(app, "para-comment-delete", "Delete Comment", Some("CmdOrCtrl+Alt+Z"))?;
    let code = item(app, "para-code", "Code Block", None)?;
    let math = item(app, "para-math", "Math Block", None)?;
    let table = item(app, "para-table", "Table", None)?;
    let hr = item(app, "para-hr", "Horizontal Rule", None)?;
    let indent = item(app, "para-indent", "Increase Indent", None)?;
    let outdent = item(app, "para-outdent", "Decrease Indent", None)?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    Submenu::with_items(
        app,
        "&Paragraph",
        true,
        &[
            &h1, &h2, &h3, &h4, &h5, &h6, &normal, &sep, &ul, &ol, &task, &quote, &comment, &delete_comment, &code, &math,
            &table, &hr, &sep2, &indent, &outdent,
        ],
    )
    .map_err(|e| e.to_string())
}

fn format_menu(app: &AppHandle) -> Result<Submenu<tauri::Wry>, String> {
    let bold = item(app, "fmt-bold", "Bold", Some("CmdOrCtrl+B"))?;
    let italic = item(app, "fmt-italic", "Italic", Some("CmdOrCtrl+I"))?;
    let underline = item(app, "fmt-underline", "Underline", Some("CmdOrCtrl+U"))?;
    let strike = item(app, "fmt-strike", "Strikethrough", None)?;
    let highlight = item(app, "fmt-highlight", "Highlight", None)?;
    let sup = item(app, "fmt-sup", "Superscript", None)?;
    let sub = item(app, "fmt-sub", "Subscript", None)?;
    let code = item(app, "fmt-code", "Inline Code", None)?;
    let math = item(app, "fmt-math", "Inline LaTeX", None)?;
    let link = item(app, "fmt-link", "Hyperlink", Some("CmdOrCtrl+K"))?;
    Submenu::with_items(
        app,
        "F&ormat",
        true,
        &[&bold, &italic, &underline, &strike, &highlight, &sup, &sub, &code, &math, &link],
    )
    .map_err(|e| e.to_string())
}
