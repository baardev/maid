use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};

use serde::Deserialize;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use crate::ai_log::{self, Usage};
use crate::config::{self, AiCommand};
use crate::menu;
use crate::state::SharedState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportOptions {
    output_path: String,
    theme: Option<String>,
    page_size: Option<String>,
    margin: Option<String>,
    /// Directory of the open document. Pandoc searches it for pictures.
    #[serde(default)]
    base_dir: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRunRequest {
    /// Label of the AI command, recorded in the AI log.
    #[serde(default)]
    command_id: Option<String>,
    prompt: String,
    text: String,
    model: Option<String>,
    /// Open document. The nearest `.maid` file at or above this path is added to the prompt.
    #[serde(default)]
    path: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRunResult {
    ok: bool,
    text: Option<String>,
    error: Option<String>,
    /// What the service reported for this call. It goes to the AI log, not to the editor.
    #[serde(skip)]
    usage: Option<Usage>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicConfig {
    theme_dir: String,
    default_theme: String,
    model: String,
    ai_commands: Vec<AiCommand>,
    margin_left: String,
    margin_right: String,
    max_width: String,
    /// Full path of `config.yaml`, shown in the settings window.
    config_path: String,
}

fn path_from_dialog(file: Option<tauri_plugin_dialog::FilePath>) -> Option<String> {
    file.and_then(|file| file.into_path().ok())
        .map(|path| path.display().to_string())
}

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("read {path}: {e}"))
}

#[tauri::command]
pub fn write_file(path: String, content: String) -> Result<(), String> {
    if let Some(parent) = PathBuf::from(&path).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    fs::write(&path, content).map_err(|e| format!("write {path}: {e}"))
}

/// File-type menu for Open: Markdown, HTML, or every file.
pub fn with_open_filters<R: tauri::Runtime>(
    dialog: tauri_plugin_dialog::FileDialogBuilder<R>,
) -> tauri_plugin_dialog::FileDialogBuilder<R> {
    dialog
        .add_filter("Markdown", &["md", "markdown", "txt"])
        .add_filter("HTML", &["html", "htm"])
        .add_filter("All files", &["*"])
}

#[tauri::command]
pub async fn open_file_dialog(app: tauri::AppHandle, title: Option<String>) -> Option<String> {
    let mut dialog = with_open_filters(
        app.dialog()
            .file()
            .set_title(title.unwrap_or_else(|| "Open".into())),
    );
    let window = app.get_webview_window("main");
    if let Some(window) = &window {
        dialog = dialog.set_parent(window);
    }
    let (tx, rx) = std::sync::mpsc::channel();
    dialog.pick_file(move |path| {
        let _ = tx.send(path);
    });
    let chosen = tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or(None))
        .await
        .unwrap_or(None);
    path_from_dialog(chosen)
}

#[tauri::command]
pub async fn save_file_dialog(
    app: tauri::AppHandle,
    default_name: String,
    kind: Option<String>,
    directory: Option<String>,
) -> Option<String> {
    let (title, label, extensions): (&str, &str, &[&str]) = match kind.as_deref() {
        Some("pdf") => ("Export PDF", "PDF", &["pdf"]),
        Some("html") => ("Export HTML", "HTML", &["html", "htm"]),
        Some("docx") => ("Export Word", "Word", &["docx"]),
        Some("odt") => ("Export ODT", "ODT", &["odt"]),
        _ => ("Save Markdown", "Markdown", &["md", "markdown"]),
    };
    let mut dialog = app
        .dialog()
        .file()
        .set_title(title)
        .add_filter(label, extensions)
        .set_file_name(default_name);
    if let Some(directory) = directory.filter(|dir| !dir.is_empty()) {
        dialog = dialog.set_directory(directory);
    }
    let window = app.get_webview_window("main");
    if let Some(window) = &window {
        dialog = dialog.set_parent(window);
    }
    // Show the dialog on the window thread. A blocking dialog from a worker
    // holds the pointer and the menus stop receiving clicks afterward.
    let (tx, rx) = std::sync::mpsc::channel();
    dialog.save_file(move |path| {
        let _ = tx.send(path);
    });
    let chosen = tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or(None))
        .await
        .unwrap_or(None);
    path_from_dialog(chosen)
}

#[tauri::command]
pub fn focus_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.set_focus().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn get_recent_files(state: tauri::State<SharedState>) -> Vec<String> {
    state
        .lock()
        .expect("state")
        .recent
        .iter()
        .map(|p| p.display().to_string())
        .collect()
}

#[tauri::command]
pub fn push_recent_file(app: tauri::AppHandle, path: String) {
    menu::remember(&app, &PathBuf::from(path));
}

#[tauri::command]
pub async fn export_pdf(
    state: tauri::State<'_, SharedState>,
    markdown: String,
    options: PdfExportOptions,
) -> Result<(), String> {
    let settings = export_settings(&state, &options);
    run_export(settings, markdown, ExportTarget::Pdf).await
}

#[tauri::command]
pub async fn export_html(
    state: tauri::State<'_, SharedState>,
    markdown: String,
    options: PdfExportOptions,
) -> Result<(), String> {
    let settings = export_settings(&state, &options);
    run_export(settings, markdown, ExportTarget::Html).await
}

#[tauri::command]
pub async fn export_docx(
    state: tauri::State<'_, SharedState>,
    markdown: String,
    options: PdfExportOptions,
) -> Result<(), String> {
    let settings = export_settings(&state, &options);
    run_export(settings, markdown, ExportTarget::Docx).await
}

#[tauri::command]
pub async fn export_odt(
    state: tauri::State<'_, SharedState>,
    markdown: String,
    options: PdfExportOptions,
) -> Result<(), String> {
    let settings = export_settings(&state, &options);
    run_export(settings, markdown, ExportTarget::Odt).await
}

#[derive(Clone, Copy)]
enum ExportTarget {
    Html,
    Pdf,
    Docx,
    Odt,
}

struct ExportSettings {
    html_cmd: String,
    pdf_cmd: String,
    docx_cmd: String,
    odt_cmd: String,
    pandoc: String,
    weasyprint: String,
    theme_dirs: Vec<PathBuf>,
    theme_name: Option<String>,
    page_size: String,
    margin: String,
    output_path: String,
    base_dir: Option<String>,
}

fn export_settings(state: &SharedState, options: &PdfExportOptions) -> ExportSettings {
    let guard = state.lock().expect("state");
    let theme_name = options
        .theme
        .clone()
        .filter(|name| !name.is_empty())
        .or_else(|| guard.active_theme.clone())
        .filter(|name| !name.is_empty())
        .or_else(|| {
            let fallback = guard.config.default_theme.clone();
            if fallback.is_empty() { None } else { Some(fallback) }
        });
    ExportSettings {
        html_cmd: guard.config.export.html.clone(),
        pdf_cmd: guard.config.export.pdf.clone(),
        docx_cmd: guard.config.export.docx.clone(),
        odt_cmd: guard.config.export.odt.clone(),
        pandoc: guard.config.pandoc.clone(),
        weasyprint: guard.config.weasyprint.clone(),
        theme_dirs: config::theme_dirs(&guard.config.theme_dir),
        theme_name,
        page_size: options
            .page_size
            .clone()
            .unwrap_or_else(|| guard.config.pdf.page_size.clone()),
        margin: options
            .margin
            .clone()
            .unwrap_or_else(|| guard.config.pdf.margin.clone()),
        output_path: options.output_path.clone(),
        base_dir: options.base_dir.clone().filter(|dir| !dir.trim().is_empty()),
    }
}

/// Pandoc and WeasyPrint block until they exit. Run them off the window thread
/// so the editor can paint the spinner and keep taking input.
async fn run_export(settings: ExportSettings, markdown: String, target: ExportTarget) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || export_document(settings, markdown, target))
        .await
        .map_err(|err| format!("export task stopped: {err}"))?
}

/// A folder in the system temp directory that is deleted when dropped.
/// Each one gets its own name, so exports running at once do not share files.
struct TempDir(PathBuf);

impl TempDir {
    fn create(prefix: &str) -> Result<Self, String> {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let name = format!("{prefix}-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let path = std::env::temp_dir().join(name);
        fs::create_dir_all(&path).map_err(|err| format!("Could not make a temporary folder: {err}"))?;
        Ok(Self(path))
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn export_document(settings: ExportSettings, markdown: String, target: ExportTarget) -> Result<(), String> {
    let ExportSettings {
        html_cmd,
        pdf_cmd,
        docx_cmd,
        odt_cmd,
        pandoc,
        weasyprint,
        theme_dirs,
        theme_name,
        page_size,
        margin,
        output_path,
        base_dir,
    } = settings;

    // The folder is deleted when `temp_dir` goes out of scope, on success or failure.
    let temp_dir = TempDir::create("maid")?;
    let temp = temp_dir.path().to_path_buf();
    let md_path = temp.join("export.md");
    fs::write(&md_path, markdown).map_err(|e| e.to_string())?;
    let resource_path = base_dir.unwrap_or_else(|| temp.display().to_string());

    // Word and ODT are one Pandoc command each. They do not use the page CSS or theme.
    if matches!(target, ExportTarget::Docx | ExportTarget::Odt) {
        let command = match target {
            ExportTarget::Docx => docx_cmd,
            ExportTarget::Odt => odt_cmd,
            _ => unreachable!(),
        };
        let vars = vec![
            ("pandoc", pandoc),
            ("weasyprint", weasyprint),
            ("input", md_path.display().to_string()),
            ("output", output_path),
            ("html", String::new()),
            ("page_css", String::new()),
            ("theme_css", String::new()),
            ("page_size", page_size),
            ("margin", margin),
            ("resource_path", resource_path),
        ];
        return run_export_command(&command, &vars, None);
    }

    let html_path = if matches!(target, ExportTarget::Pdf) {
        temp.join("export.html")
    } else {
        PathBuf::from(&output_path)
    };
    let page_css = temp.join("page.css");
    fs::write(
        &page_css,
        format!("@page {{ size: {page_size}; margin: {margin}; }}\nbody {{ font-family: serif; }}\n"),
    )
    .map_err(|e| e.to_string())?;

    let theme_css = match theme_name.as_deref() {
        Some(name) => Some(config::resolve_theme_file(&theme_dirs, name)?),
        None => None,
    };

    let html_display = html_path.display().to_string();
    let mut vars = vec![
        ("pandoc", pandoc),
        ("weasyprint", weasyprint),
        ("input", md_path.display().to_string()),
        ("output", html_display.clone()),
        ("html", html_display),
        ("page_css", page_css.display().to_string()),
        ("theme_css", theme_css.as_ref().map(|p| p.display().to_string()).unwrap_or_default()),
        ("page_size", page_size),
        ("margin", margin),
        ("resource_path", resource_path),
    ];
    run_export_command(&html_cmd, &vars, theme_css.as_deref())?;
    if let Some(path) = theme_css.as_deref() {
        let css = fs::read_to_string(path)
            .map_err(|err| format!("Could not read theme {}: {err}", path.display()))?;
        embed_theme_css(&html_path, &css)?;
    }

    if matches!(target, ExportTarget::Pdf) {
        if let Some(slot) = vars.iter_mut().find(|(key, _)| *key == "output") {
            slot.1 = output_path;
        }
        run_export_command(&pdf_cmd, &vars, theme_css.as_deref())?;
    }
    Ok(())
}

fn run_export_command(
    template: &str,
    vars: &[(&str, String)],
    theme_css: Option<&std::path::Path>,
) -> Result<(), String> {
    let words = shell_words(template)?;
    let mut args = Vec::new();
    for word in words {
        if word == "{theme_css_arg}" {
            if let Some(path) = theme_css {
                args.push("--css".to_string());
                args.push(path.display().to_string());
            }
            continue;
        }
        let expanded = substitute(&word, vars);
        if !expanded.is_empty() {
            args.push(expanded);
        }
    }
    if args.is_empty() {
        return Err("export command is empty".into());
    }
    let program = args.remove(0);
    let output = Command::new(&program)
        .args(&args)
        .output()
        .map_err(|e| format!("run {program}: {e}"))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let detail = if stderr.trim().is_empty() { stdout } else { stderr };
    Err(format!("{program} failed: {detail}"))
}

/// Put the selected theme in the HTML if the export command did not already embed it.
fn embed_theme_css(html_path: &std::path::Path, css: &str) -> Result<(), String> {
    let mut html = fs::read_to_string(html_path)
        .map_err(|err| format!("read {}: {err}", html_path.display()))?;
    if html.contains("id=\"maid-theme\"") || css_already_present(&html, css) {
        return Ok(());
    }
    let safe = css.replace("</style", "<\\/style");
    let tag = format!("<style id=\"maid-theme\">\n{safe}\n</style>\n");
    if let Some(at) = html.find("</head>") {
        html.insert_str(at, &tag);
    } else {
        html.insert_str(0, &tag);
    }
    fs::write(html_path, html).map_err(|err| format!("write {}: {err}", html_path.display()))
}

fn css_already_present(html: &str, css: &str) -> bool {
    let probe: String = css.chars().filter(|ch| !ch.is_whitespace()).take(48).collect();
    if probe.len() < 12 {
        return false;
    }
    let compact: String = html.chars().filter(|ch| !ch.is_whitespace()).collect();
    compact.contains(&probe)
}

fn substitute(token: &str, vars: &[(&str, String)]) -> String {
    let mut out = token.to_string();
    for (key, value) in vars {
        out = out.replace(&format!("{{{key}}}"), value);
    }
    out
}

/// Split a command template on whitespace, keeping quoted strings intact.
fn shell_words(input: &str) -> Result<Vec<String>, String> {
    let mut words = Vec::new();
    let mut current = String::new();
    let mut chars = input.chars().peekable();
    let mut quote: Option<char> = None;
    while let Some(ch) = chars.next() {
        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) if ch == '\\' => {
                if let Some(next) = chars.next() {
                    current.push(next);
                }
            }
            Some(_) => current.push(ch),
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch.is_whitespace() => {
                if !current.is_empty() {
                    words.push(std::mem::take(&mut current));
                }
            }
            None if ch == '\\' => {
                if let Some(next) = chars.next() {
                    current.push(next);
                }
            }
            None => current.push(ch),
        }
    }
    if quote.is_some() {
        return Err("unclosed quote in export command".into());
    }
    if !current.is_empty() {
        words.push(current);
    }
    Ok(words)
}

/// The text of `config.yaml` as it is on disk now, so edits made in another
/// program show up. The copy read at startup is the fallback.
#[tauri::command]
pub fn load_config(state: tauri::State<SharedState>) -> String {
    fs::read_to_string(config::config_path())
        .unwrap_or_else(|_| state.lock().expect("state").config_yaml.clone())
}

/// Save `config.yaml`. The text is checked first, so a typo is reported and
/// the file on disk stays as it was.
#[tauri::command]
pub fn save_config(state: tauri::State<SharedState>, yaml: String) -> Result<(), String> {
    let parsed: config::Config = serde_yaml::from_str(&yaml).map_err(|e| format!("Not saved. {e}"))?;
    fs::write(config::config_path(), &yaml).map_err(|e| e.to_string())?;
    let mut guard = state.lock().expect("state");
    guard.config = parsed;
    guard.config_yaml = yaml;
    guard.themes = config::theme_groups(&config::theme_dirs(&guard.config.theme_dir));
    Ok(())
}

#[tauri::command]
pub fn list_themes(state: tauri::State<SharedState>) -> Vec<String> {
    state
        .lock()
        .expect("state")
        .themes
        .iter()
        .flatten()
        .cloned()
        .collect()
}

#[tauri::command]
pub fn read_theme(state: tauri::State<SharedState>, name: String) -> Result<String, String> {
    let guard = state.lock().expect("state");
    let dirs = config::theme_dirs(&guard.config.theme_dir);
    let path = config::resolve_theme_file(&dirs, &name)?;
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_app_config(state: tauri::State<SharedState>) -> PublicConfig {
    let guard = state.lock().expect("state");
    PublicConfig {
        theme_dir: guard.config.theme_dir.clone(),
        default_theme: guard.config.default_theme.clone(),
        model: guard.config.openrouter.default_primary_model.clone(),
        ai_commands: guard.config.ai_commands.clone(),
        margin_left: config::css_size(&guard.config.editor.margin_left, "30px"),
        margin_right: config::css_size(&guard.config.editor.margin_right, "30px"),
        max_width: config::css_size(&guard.config.editor.max_width, "none"),
        config_path: config::config_path().display().to_string(),
    }
}

/// A log file as text, with the path it was read from.
#[derive(serde::Serialize)]
pub struct LogFile {
    path: String,
    text: String,
}

/// Read the AI log for the **View AI Log** window. A log that does not exist
/// yet is an empty one. An empty `ai_log` setting means the log is off.
#[tauri::command]
pub fn read_ai_log(state: tauri::State<SharedState>) -> Result<LogFile, String> {
    let setting = state.lock().expect("state").config.ai_log.trim().to_string();
    if setting.is_empty() {
        return Err("The AI log is turned off. Set ai_log in config.yaml to turn it on.".into());
    }
    let path = config::resolve_config_path(&setting);
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(err) => return Err(format!("read {}: {err}", path.display())),
    };
    Ok(LogFile { path: path.display().to_string(), text })
}

/// The most of the Vite log the window shows. A long-running dev server can
/// write far more than a window can sensibly display.
const VITE_LOG_TAIL_BYTES: usize = 256 * 1024;

/// Read `.maid-vite.log` for the **View Vite Log** window. Only the end of a
/// long log is returned. `maid.sh` keeps the file in the project folder, so
/// Maid can find it only when it was started by `maid.sh`.
#[tauri::command]
pub fn read_vite_log() -> Result<LogFile, String> {
    let Some(path) = config::vite_log_path() else {
        return Err(
            "Maid was not started with maid.sh, so it does not know where the Vite log is. \
             The log is .maid-vite.log in the project folder."
                .into(),
        );
    };
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(err) => return Err(format!("read {}: {err}", path.display())),
    };
    Ok(LogFile { path: path.display().to_string(), text: log_tail(&bytes, VITE_LOG_TAIL_BYTES) })
}

/// The last `limit` bytes of a log as text. A cut log starts at a whole line,
/// with a note saying that the beginning was left out.
fn log_tail(bytes: &[u8], limit: usize) -> String {
    if bytes.len() <= limit {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut rest = &bytes[bytes.len() - limit..];
    if let Some(newline) = rest.iter().position(|&b| b == b'\n') {
        rest = &rest[newline + 1..];
    }
    format!("[Earlier lines left out. Showing the last {} KB.]\n{}", limit / 1024, String::from_utf8_lossy(rest))
}

const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1/chat/completions";
const OLLAMA_URL: &str = "http://127.0.0.1:11434/api/chat";

/// Config values one AI call needs, copied so the call can run off the window thread.
struct AiSettings {
    env_name: String,
    primary_default: String,
    secondary_default: String,
    include_maid: bool,
    local_models: Vec<String>,
    log_path: String,
}

/// A model call can take a minute. It runs on a worker thread so the editor
/// can paint the spinner and keep taking input while it waits.
#[tauri::command]
pub async fn ai_run(
    state: tauri::State<'_, SharedState>,
    request: AiRunRequest,
) -> Result<AiRunResult, String> {
    let settings = {
        let guard = state.lock().expect("state");
        AiSettings {
            env_name: guard.config.openrouter.api_key_env.clone(),
            primary_default: guard.config.openrouter.default_primary_model.clone(),
            secondary_default: guard.config.openrouter.default_secondary_model.clone(),
            include_maid: guard.maid_prompt_enabled,
            local_models: guard.config.localmodels.clone(),
            log_path: guard.config.ai_log.trim().to_string(),
        }
    };
    // A stopped worker is reported as a failed call, so the editor shows a message.
    Ok(tauri::async_runtime::spawn_blocking(move || run_ai(settings, request))
        .await
        .unwrap_or_else(|err| AiRunResult {
            usage: None,
            ok: false,
            text: None,
            error: Some(format!("The AI task stopped: {err}")),
        }))
}

fn run_ai(settings: AiSettings, request: AiRunRequest) -> AiRunResult {
    let AiSettings { env_name, primary_default, secondary_default, include_maid, local_models, log_path } = settings;
    let command = request.command_id.clone().unwrap_or_default();
    let query = request.prompt.clone();
    let input_chars = request.text.chars().count();
    // A failed write must not fail the AI call, so the error only goes to stderr.
    let log_call = |model: &str, result: &AiRunResult| {
        if log_path.is_empty() {
            return;
        }
        let entry = ai_log::Entry {
            command: &command,
            model,
            query: &query,
            error: if result.ok { None } else { Some(result.error.as_deref().unwrap_or("failed")) },
            input_chars,
            usage: result.usage.as_ref(),
        };
        if let Err(err) = ai_log::append(&config::resolve_config_path(&log_path), &entry) {
            eprintln!("[maid] could not write the AI log: {err}");
        }
    };
    let primary = request
        .model
        .filter(|model| !model.is_empty())
        .unwrap_or(primary_default);
    let secondary = secondary_default
        .trim()
        .to_string();
    let secondary = if secondary.is_empty() || secondary == primary.trim() {
        None
    } else {
        Some(secondary)
    };
    let project = if include_maid {
        match project_instructions(request.path.as_deref()) {
            Ok(text) => text,
            Err(err) => {
                return AiRunResult {
                    usage: None,
                    ok: false,
                    text: None,
                    error: Some(err),
                };
            }
        }
    } else {
        None
    };
    let messages = serde_json::json!([
        {"role": "system", "content": system_prompt(&request.prompt, project.as_deref())},
        {"role": "user", "content": request.text}
    ]);
    let first = call_model(&primary, &messages, &env_name, &local_models);
    log_call(&primary, &first);
    if first.ok {
        return first;
    }
    let Some(secondary) = secondary else {
        return first;
    };
    let second = call_model(&secondary, &messages, &env_name, &local_models);
    log_call(&secondary, &second);
    if second.ok {
        return second;
    }
    AiRunResult {
        usage: None,
        ok: false,
        text: None,
        error: Some(format!(
            "{}\n\nThe secondary model also failed: {}",
            first.error.unwrap_or_else(|| format!("{primary} failed")),
            second.error.unwrap_or_else(|| format!("{secondary} failed"))
        )),
    }
}

fn call_model(
    model: &str,
    messages: &serde_json::Value,
    env_name: &str,
    local_models: &[String],
) -> AiRunResult {
    let local = config::is_local_model(model, local_models);
    let key = if local {
        None
    } else {
        match std::env::var(env_name) {
            Ok(key) if !key.is_empty() => Some(key),
            _ => {
                return AiRunResult {
                    usage: None,
                    ok: false,
                    text: None,
                    error: Some(format!(
                        "Set the {env_name} environment variable to your OpenRouter API key."
                    )),
                };
            }
        }
    };
    let (url, service, body) = if local {
        (
            OLLAMA_URL,
            "Ollama",
            serde_json::json!({
                "model": model,
                "messages": messages,
                "think": false,
                "stream": false
            }),
        )
    } else {
        (
            OPENROUTER_URL,
            "OpenRouter",
            // `usage.include` makes the reply carry the cost of the call.
            serde_json::json!({ "model": model, "messages": messages, "usage": { "include": true } }),
        )
    };
    let response = if let Some(key) = key {
        ureq::post(url)
            .set("Authorization", &format!("Bearer {key}"))
            .set("Content-Type", "application/json")
            .send_json(body)
    } else {
        ureq::post(url)
            .set("Content-Type", "application/json")
            .send_json(body)
    };
    chat_result(service, local, response)
}

/// Token counts and cost from a chat reply. OpenRouter reports the cost of the
/// call. Ollama runs on this computer, so its calls cost nothing.
fn read_usage(reply: &serde_json::Value, local: bool) -> Usage {
    if local {
        return Usage {
            prompt_tokens: reply["prompt_eval_count"].as_u64(),
            completion_tokens: reply["eval_count"].as_u64(),
            cost: Some(0.0),
        };
    }
    let usage = &reply["usage"];
    Usage {
        prompt_tokens: usage["prompt_tokens"].as_u64(),
        completion_tokens: usage["completion_tokens"].as_u64(),
        cost: usage["cost"].as_f64(),
    }
}

fn service_error_detail(body: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    let text = value["error"]["message"]
        .as_str()
        .or_else(|| value["error"].as_str())?;
    let text = text.trim();
    if text.is_empty() { None } else { Some(text.to_string()) }
}

fn chat_result(service: &str, local: bool, response: Result<ureq::Response, ureq::Error>) -> AiRunResult {
    let response = match response {
        Ok(response) => response,
        Err(ureq::Error::Status(_code, response)) => {
            let body = response.into_string().unwrap_or_default();
            let detail = service_error_detail(&body).unwrap_or_else(|| body.trim().to_string());
            let detail = if detail.is_empty() {
                format!("{service} request failed")
            } else {
                format!("{service} request failed: {detail}")
            };
            return AiRunResult {
                usage: None,
                ok: false,
                text: None,
                error: Some(detail),
            };
        }
        Err(err) => {
            return AiRunResult {
                usage: None,
                ok: false,
                text: None,
                error: Some(format!("{service} request failed: {err}")),
            };
        }
    };
    let parsed: serde_json::Value = match response.into_json() {
        Ok(parsed) => parsed,
        Err(err) => {
            return AiRunResult {
                usage: None,
                ok: false,
                text: None,
                error: Some(format!("{service} returned an unreadable response: {err}")),
            };
        }
    };
    let text = if local {
        parsed["message"]["content"].as_str()
    } else {
        parsed["choices"][0]["message"]["content"].as_str()
    };
    let text = text.filter(|text| !text.trim().is_empty());
    let usage = Some(read_usage(&parsed, local));
    match text {
        Some(text) => AiRunResult {
            usage,
            ok: true,
            text: Some(text.trim().to_string()),
            error: None,
        },
        None => AiRunResult {
            usage: None,
            ok: false,
            text: None,
            error: Some(format!(
                "{service} returned no text: {}",
                parsed["error"]["message"].as_str().unwrap_or("unknown error")
            )),
        },
    }
}

/// Closest `.maid` file, starting at the document's directory and walking upward.
fn nearest_maid(document: &std::path::Path) -> Option<PathBuf> {
    let mut dir = document.parent()?.to_path_buf();
    loop {
        let candidate = dir.join(".maid");
        if candidate.is_file() {
            return Some(candidate);
        }
        if !dir.pop() {
            return None;
        }
    }
}

fn project_instructions(path: Option<&str>) -> Result<Option<String>, String> {
    let Some(path) = path.map(str::trim).filter(|path| !path.is_empty()) else {
        return Ok(None);
    };
    let Some(file) = nearest_maid(std::path::Path::new(path)) else {
        return Ok(None);
    };
    fs::read_to_string(&file).map(Some).map_err(|err| format!("Could not read {}: {err}", file.display()))
}

fn system_prompt(task: &str, project: Option<&str>) -> String {
    match project.map(str::trim).filter(|text| !text.is_empty()) {
        Some(project) => format!(
            "{task}\n\nFollow these project instructions for tone, audience, and purpose. Do not include them in the result.\n\n{project}"
        ),
        None => task.to_string(),
    }
}

/// Relaunch Maid after this process has exited. `path` is reopened when set.
#[tauri::command]
pub fn restart_app(app: tauri::AppHandle, path: Option<String>) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|err| format!("Could not find Maid: {err}"))?;
    let file = path.unwrap_or_default();
    let script = r#"while kill -0 "$MAID_PID" 2>/dev/null; do sleep 0.05; done
if [ -n "$MAID_FILE" ]; then exec "$MAID_EXE" "$MAID_FILE"; else exec "$MAID_EXE"; fi"#;
    Command::new("setsid")
        .args(["-f", "bash", "-c", script])
        .env("MAID_PID", std::process::id().to_string())
        .env("MAID_EXE", exe)
        .env("MAID_FILE", file)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| format!("Could not restart: {err}"))?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn set_window_title(window: tauri::WebviewWindow, title: String) {
    let _ = window.set_title(&title);
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchFile {
    path: String,
    content: String,
}

/// Hand the command-line file to the editor once, then forget it.
#[tauri::command]
pub fn take_launch_file(app: tauri::AppHandle) -> Result<Option<LaunchFile>, String> {
    let (path, error) = {
        let state = app.state::<SharedState>();
        let mut guard = state.lock().expect("state");
        guard.launch_pending = false;
        (guard.launch_file.take(), guard.launch_error.take())
    };
    if let Some(error) = error {
        return Err(error);
    }
    let Some(path) = path else {
        return Ok(None);
    };
    let content = fs::read_to_string(&path)
        .map_err(|err| format!("Could not open {}: {err}", path.display()))?;
    menu::remember(&app, &path);
    Ok(Some(LaunchFile {
        path: path.display().to_string(),
        content,
    }))
}

#[tauri::command]
pub fn write_clipboard(text: String) -> Result<(), String> {
    crate::clipboard::write_text(&text)
}

/// Save a copied picture next to the open document. The result is a relative path.
#[tauri::command]
pub fn paste_clipboard_image(document_path: String) -> Result<String, String> {
    crate::clipboard::save_clipboard_image(&document_path)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_short_log_is_shown_whole() {
        assert_eq!(super::log_tail(b"one\ntwo\n", 100), "one\ntwo\n");
        assert_eq!(super::log_tail(b"", 100), "");
    }

    #[test]
    fn a_long_log_is_cut_at_a_line_start_with_a_note() {
        let log = "aaaa\nbbbb\ncccc\n";
        let shown = super::log_tail(log.as_bytes(), 8);
        assert!(shown.starts_with("[Earlier lines left out."));
        assert!(shown.ends_with("\ncccc\n"));
        assert!(!shown.contains("aaaa"));
        assert!(!shown.contains("bbbb"));
    }

    #[test]
    fn temp_folder_is_removed_when_dropped() {
        let first = super::TempDir::create("maid-test").unwrap();
        let second = super::TempDir::create("maid-test").unwrap();
        assert_ne!(first.path(), second.path());
        std::fs::write(first.path().join("export.html"), "x").unwrap();
        let path = first.path().to_path_buf();
        assert!(path.exists());
        drop(first);
        assert!(!path.exists());
        assert!(second.path().exists());
    }

    #[test]
    fn reads_openrouter_cost_and_tokens() {
        let reply = serde_json::json!({
            "choices": [{"message": {"content": "hi"}}],
            "usage": {"prompt_tokens": 747, "completion_tokens": 102, "cost": 0.0001277694}
        });
        let usage = super::read_usage(&reply, false);
        assert_eq!(usage.prompt_tokens, Some(747));
        assert_eq!(usage.completion_tokens, Some(102));
        assert_eq!(usage.cost, Some(0.0001277694));
    }

    #[test]
    fn local_calls_cost_nothing() {
        let reply = serde_json::json!({"prompt_eval_count": 30, "eval_count": 12});
        let usage = super::read_usage(&reply, true);
        assert_eq!(usage.prompt_tokens, Some(30));
        assert_eq!(usage.completion_tokens, Some(12));
        assert_eq!(usage.cost, Some(0.0));
    }

    #[test]
    fn a_reply_without_usage_leaves_the_cost_empty() {
        let usage = super::read_usage(&serde_json::json!({}), false);
        assert_eq!(usage.cost, None);
    }

    use super::{embed_theme_css, nearest_maid, service_error_detail, shell_words, substitute, system_prompt};

    #[test]
    fn reads_a_model_missing_error() {
        let openai = r#"{"error":{"message":"model 'qwen3:4b' not found","type":"not_found_error"}}"#;
        let native = r#"{"error":"model 'qwen3:4b' not found"}"#;
        assert_eq!(service_error_detail(openai).as_deref(), Some("model 'qwen3:4b' not found"));
        assert_eq!(service_error_detail(native).as_deref(), Some("model 'qwen3:4b' not found"));
    }

    #[test]
    fn splits_quoted_export_commands() {
        let words = shell_words(r#"pandoc --css "/tmp/my theme.css" -o out.html in.md"#).unwrap();
        assert_eq!(
            words,
            vec!["pandoc", "--css", "/tmp/my theme.css", "-o", "out.html", "in.md"]
        );
    }

    #[test]
    fn substitutes_placeholders() {
        let vars = vec![("pandoc", "pandoc".into()), ("output", "/tmp/a.html".into())];
        assert_eq!(substitute("{pandoc}", &vars), "pandoc");
        assert_eq!(substitute("{output}", &vars), "/tmp/a.html");
    }

    #[test]
    fn embeds_theme_css_into_html() {
        let dir = std::env::temp_dir().join(format!("maid-embed-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("out.html");
        std::fs::write(&path, "<html><head><title>x</title></head><body>Hi</body></html>").unwrap();
        embed_theme_css(&path, "body { color: #123456; }").unwrap();
        let html = std::fs::read_to_string(&path).unwrap();
        assert!(html.contains("id=\"maid-theme\""));
        assert!(html.contains("color: #123456"));
        embed_theme_css(&path, "body { color: #123456; }").unwrap();
        let again = std::fs::read_to_string(&path).unwrap();
        assert_eq!(again.matches("id=\"maid-theme\"").count(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn nearest_maid_uses_the_closest_file_above_the_document() {
        let root = std::env::temp_dir().join(format!("maid-proj-{}", std::process::id()));
        let chapter = root.join("books").join("tholonia").join("chapter");
        std::fs::create_dir_all(&chapter).unwrap();
        let book = root.join("books").join("tholonia").join(".maid");
        std::fs::write(&book, "Voice of the book.").unwrap();
        let doc = chapter.join("one.md");
        assert_eq!(nearest_maid(&doc).unwrap(), book);

        let closer = chapter.join(".maid");
        std::fs::write(&closer, "Voice of the chapter.").unwrap();
        assert_eq!(nearest_maid(&doc).unwrap(), closer);

        let prompt = system_prompt("Rewrite the text.", Some("  Voice of the chapter.  "));
        assert!(prompt.starts_with("Rewrite the text."));
        assert!(prompt.contains("Voice of the chapter."));
        assert_eq!(system_prompt("Rewrite the text.", Some("  ")), "Rewrite the text.");
        let _ = std::fs::remove_dir_all(root);
    }
}
