use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    #[serde(default = "default_theme_dir")]
    pub theme_dir: String,
    #[serde(default)]
    pub default_theme: String,
    #[serde(default = "default_pandoc")]
    pub pandoc: String,
    #[serde(default = "default_weasyprint")]
    pub weasyprint: String,
    #[serde(default)]
    pub pdf: PdfConfig,
    #[serde(default)]
    pub editor: EditorConfig,
    #[serde(default)]
    pub export: ExportConfig,
    #[serde(default)]
    pub openrouter: OpenRouterConfig,
    /// Ollama model tags. An AI command whose model matches one of these uses the local server.
    #[serde(default)]
    pub localmodels: Vec<String>,
    #[serde(default = "default_ai_commands")]
    pub ai_commands: Vec<AiCommand>,
    /// CSV file that records every AI call. An empty value turns the log off.
    #[serde(default = "default_ai_log")]
    pub ai_log: String,
}

/// True when `model` is one of the names listed under `localmodels`.
pub fn is_local_model(model: &str, local: &[String]) -> bool {
    let model = model.trim();
    !model.is_empty() && local.iter().any(|name| name.trim() == model)
}

#[derive(Debug, Clone, Deserialize)]
pub struct PdfConfig {
    #[serde(default = "default_page_size")]
    pub page_size: String,
    #[serde(default = "default_margin")]
    pub margin: String,
}

impl Default for PdfConfig {
    fn default() -> Self {
        Self {
            page_size: default_page_size(),
            margin: default_margin(),
        }
    }
}

/// Edges of the writing page. Lengths are CSS sizes such as `30px` or `2cm`.
/// An empty `max_width` lets the page grow with the window.
#[derive(Debug, Clone, Deserialize)]
pub struct EditorConfig {
    #[serde(default = "default_margin_left")]
    pub margin_left: String,
    #[serde(default = "default_margin_right")]
    pub margin_right: String,
    #[serde(default)]
    pub max_width: String,
}

impl Default for EditorConfig {
    fn default() -> Self {
        Self {
            margin_left: default_margin_left(),
            margin_right: default_margin_right(),
            max_width: String::new(),
        }
    }
}

fn default_margin_left() -> String {
    "30px".into()
}

fn default_margin_right() -> String {
    "30px".into()
}

/// A CSS length safe to drop into a stylesheet, or `fallback`.
pub fn css_size(value: &str, fallback: &str) -> String {
    let value = value.trim();
    if value.is_empty() || !is_css_size(value) {
        return fallback.into();
    }
    value.into()
}

fn is_css_size(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    if lower == "none" || lower == "auto" || lower == "0" {
        return true;
    }
    let Some(unit_at) = lower.find(|c: char| c.is_ascii_alphabetic() || c == '%') else {
        return false;
    };
    let (num, unit) = lower.split_at(unit_at);
    if !is_css_number(num) {
        return false;
    }
    matches!(
        unit,
        "px" | "in" | "cm" | "mm" | "pt" | "pc" | "em" | "rem" | "ch" | "vw" | "vh" | "%"
    )
}

fn is_css_number(num: &str) -> bool {
    let bytes = num.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    let start = if bytes[0] == b'+' || bytes[0] == b'-' { 1 } else { 0 };
    if start >= bytes.len() {
        return false;
    }
    let mut dot = false;
    for &byte in &bytes[start..] {
        if byte == b'.' {
            if dot {
                return false;
            }
            dot = true;
        } else if !byte.is_ascii_digit() {
            return false;
        }
    }
    true
}

/// Command templates for File → Export.
///
/// Tokens in `{braces}` are replaced at export time. `{theme_css_arg}` is
/// `--css <theme path>` when a theme is active, and nothing otherwise.
#[derive(Debug, Clone, Deserialize)]
pub struct ExportConfig {
    #[serde(default = "default_html_command")]
    pub html: String,
    #[serde(default = "default_pdf_command")]
    pub pdf: String,
    #[serde(default = "default_docx_command")]
    pub docx: String,
    #[serde(default = "default_odt_command")]
    pub odt: String,
}

impl Default for ExportConfig {
    fn default() -> Self {
        Self {
            html: default_html_command(),
            pdf: default_pdf_command(),
            docx: default_docx_command(),
            odt: default_odt_command(),
        }
    }
}

pub fn default_html_command() -> String {
    "{pandoc} -f markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout -t html5 --standalone --embed-resources --mathml --css {page_css} {theme_css_arg} -o {output} {input}".into()
}

pub fn default_pdf_command() -> String {
    "{weasyprint} {html} {output}".into()
}

/// Markdown extensions shared by every Pandoc export.
const PANDOC_FROM: &str =
    "markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout";

pub fn default_docx_command() -> String {
    format!(
        "{{pandoc}} -f {PANDOC_FROM} --resource-path={{resource_path}} -t docx -o {{output}} {{input}}"
    )
}

pub fn default_odt_command() -> String {
    format!(
        "{{pandoc}} -f {PANDOC_FROM} --resource-path={{resource_path}} -t odt -o {{output}} {{input}}"
    )
}

#[derive(Debug, Clone, Deserialize)]
pub struct OpenRouterConfig {
    #[serde(default = "default_api_key_env")]
    pub api_key_env: String,
    /// Used when a command does not set its own model. Tried before `default_secondary_model`.
    #[serde(default = "default_model", alias = "model")]
    pub default_primary_model: String,
    /// Tried when the first model call fails.
    #[serde(default = "default_secondary_model")]
    pub default_secondary_model: String,
}

impl Default for OpenRouterConfig {
    fn default() -> Self {
        Self {
            api_key_env: default_api_key_env(),
            default_primary_model: default_model(),
            default_secondary_model: default_secondary_model(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, serde::Serialize)]
pub struct AiCommand {
    pub id: String,
    pub label: String,
    pub prompt: String,
    #[serde(default)]
    pub model: Option<String>,
}

fn default_ai_log() -> String {
    "ai_log.csv".into()
}

/// Resolve a path from `config.yaml`: `~` is the home directory, and a path
/// with no folder in front of it is read from the config folder.
pub fn resolve_config_path(path: &str) -> PathBuf {
    resolve_in(&config_dir(), &expand_home(path))
}

fn resolve_in(dir: &Path, path: &Path) -> PathBuf {
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        dir.join(path)
    }
}

/// Replace a leading `~` with the home directory.
pub fn expand_home(path: &str) -> PathBuf {
    match path.strip_prefix("~/") {
        Some(rest) => base_dir().home_dir().join(rest),
        None if path == "~" => base_dir().home_dir().to_path_buf(),
        None => PathBuf::from(path),
    }
}

fn default_theme_dir() -> String {
    String::new()
}
fn default_pandoc() -> String {
    "pandoc".into()
}
fn default_weasyprint() -> String {
    "weasyprint".into()
}
fn default_page_size() -> String {
    "A4".into()
}
fn default_margin() -> String {
    "2cm".into()
}
fn default_api_key_env() -> String {
    "OPENROUTER_API_KEY".into()
}
fn default_model() -> String {
    "openai/gpt-4o-mini".into()
}
fn default_secondary_model() -> String {
    "anthropic/claude-haiku-5.5".into()
}

/// Model id without the provider, so `openai/gpt-6.2-sol` shows as `gpt-6.2-sol`.
pub fn model_short_name(model: &str) -> &str {
    model.rsplit('/').next().unwrap_or(model)
}

/// `$` through `$$$$` from output price per 1M tokens:
/// under $1, under $8, under $16, and $16 or more.
pub fn model_cost_marks(model: &str) -> &'static str {
    match model_short_name(model) {
        "gpt-6-luna" | "claude-haiku-5.5" | "glm-5.3-flash" => "$",
        "glm-5" | "qwen4-max" | "glm-5.3" | "glm-5.2" | "glm-5.1" | "gpt-6.1-terra" => "$$",
        "gpt-6.2-sol" | "gpt-6.1-sol" | "claude-sonnet-5.5" | "claude-sonnet-5" => "$$$",
        "claude-opus-5.5" | "claude-opus-5" | "gpt-6.2-astra" => "$$$$",
        _ => "",
    }
}

pub fn ai_menu_label(label: &str, model: &str) -> String {
    let name = model_short_name(model);
    match model_cost_marks(model) {
        "" => format!("{label} ({name})"),
        marks => format!("{label} ({name}) {marks}"),
    }
}

fn default_ai_commands() -> Vec<AiCommand> {
    vec![
        AiCommand {
            id: "spell".into(),
            label: "Spell and Grammar Check".into(),
            prompt: "Correct spelling, grammar, and punctuation while preserving the original meaning and writing style. Return only the corrected text.".into(),
            model: None,
        },
        AiCommand {
            id: "clarity".into(),
            label: "Improve Clarity".into(),
            prompt: "Rewrite the selected text to improve clarity and readability. Preserve the meaning. Return only the rewritten text.".into(),
            model: None,
        },
        AiCommand {
            id: "concise".into(),
            label: "Make Concise".into(),
            prompt: "Reduce unnecessary wording while preserving all essential information. Return only the rewritten text.".into(),
            model: None,
        },
        AiCommand {
            id: "academic".into(),
            label: "Academic Rewrite".into(),
            prompt: "Rewrite the selected text using a formal academic writing style. Preserve the meaning. Return only the rewritten text.".into(),
            model: None,
        },
        AiCommand {
            id: "spanish".into(),
            label: "Translate to Spanish".into(),
            prompt: "Translate the selected text into Spanish. Return only the translation.".into(),
            model: None,
        },
        AiCommand {
            id: "htmltable".into(),
            label: "Convert Table to HTML".into(),
            prompt: "Convert this Markdown table into one HTML table. Keep every cell's text, links, emphasis, and alignment. Put the header row in thead and the remaining rows in tbody. Return only the table element. Do not wrap it in a code fence or add any explanation.".into(),
            model: Some("openai/gpt-6.2-sol".into()),
        },
    ]
}

const DEFAULT_YAML: &str = r#"# Maid settings. Restart the app after editing this file.
# Folders of extra .css themes, separated by ; or , . Empty loads only the
# bundled themes. A name with no leading folder is read from this config
# folder, and ~ is the home directory. A file in an earlier folder wins over
# a file of the same name in a later one.
theme_dir: ""
default_theme: ""
# Page edges. Lengths use CSS units such as in, cm, px, or rem.
# Leave max_width empty so the page grows with the window.
editor:
  margin_left: 30px
  margin_right: 30px
  max_width: ""
pandoc: pandoc
weasyprint: weasyprint
pdf:
  page_size: A4
  margin: 2cm
# Tokens: {pandoc} {weasyprint} {input} {output} {html} {page_css}
# {theme_css} {theme_css_arg} {page_size} {margin} {resource_path}
# HTML export runs export.html. PDF runs export.html into a temp file, then export.pdf.
# Word export runs export.docx. ODT export runs export.odt.
export:
  html: "{pandoc} -f markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout -t html5 --standalone --embed-resources --mathml --css {page_css} {theme_css_arg} -o {output} {input}"
  pdf: "{weasyprint} {html} {output}"
  docx: "{pandoc} -f markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout --resource-path={resource_path} -t docx -o {output} {input}"
  odt: "{pandoc} -f markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout --resource-path={resource_path} -t odt -o {output} {input}"
# Paste one of these ids into default_primary_model, default_secondary_model,
# or a command's model field.
# Prices are USD per 1M tokens, input / output, checked 2026-11-28.
# GPT: OpenAI standard, short context. Claude and Qwen: OpenRouter.
# GLM: Z.ai list price.
# Cost marks follow output price: $ under 1, $$ under 8, $$$ under 16, $$$$ at 16 and above.
#
# GPT
# openai/gpt-6.2-astra       8.00 / 40.00  $$$$
# openai/gpt-6.2-sol         2.00 / 10.00  $$$
# openai/gpt-6.1-sol         2.00 / 10.00  $$$
# openai/gpt-6.1-terra       1.00 /  5.00  $$
# openai/gpt-6-luna          0.10 /  0.50  $
#
# Claude
# anthropic/claude-opus-5.5    4.00 / 20.00  $$$$
# anthropic/claude-opus-5      5.00 / 25.00  $$$$
# anthropic/claude-sonnet-5.5  2.00 / 10.00  $$$
# anthropic/claude-sonnet-5    2.00 / 10.00  $$$
# anthropic/claude-haiku-5.5   0.10 /  0.50  $
#
# GLM
# z-ai/glm-5.3            1.40 / 4.40  $$
# z-ai/glm-5.2            1.40 / 4.40  $$
# z-ai/glm-5.1            1.40 / 4.40  $$
# z-ai/glm-5              1.00 / 3.20  $$
# z-ai/glm-5.3-flash      0.15 / 0.50  $
#
# Qwen flagship
# qwen/qwen4-max          1.43 / 4.28  $$
#
# Inexpensive short edits (grammar, spelling, small rewrites)
# anthropic/claude-haiku-5.5   0.10 / 0.50  $
# The API key goes in a file named .env in the same folder as this file:
#   OPENROUTER_API_KEY=your-key
openrouter:
  api_key_env: OPENROUTER_API_KEY
  default_primary_model: openai/gpt-4o-mini
  default_secondary_model: anthropic/claude-haiku-5.5
# A command uses default_primary_model unless it sets model to another id.
# If that call fails, Maid tries default_secondary_model.
# A name listed under localmodels runs on Ollama at http://127.0.0.1:11434.
# When a command's model is one of those names, Maid sends that command to
# Ollama. Every other model uses OpenRouter. Ollama is expected to be running.
localmodels: []
# Every AI call adds a row to this CSV file: time, command, model, prompt,
# status, token counts, and cost in USD. A name with no folder is kept beside
# this file. Set it to "" to turn the log off.
ai_log: ai_log.csv
ai_commands:
  - id: spell
    label: Spell and Grammar Check
    model: anthropic/claude-haiku-5.5
    prompt: >
      Correct spelling, grammar, and punctuation while preserving the original
      meaning and writing style. Return only the corrected text.
  - id: clarity
    label: Improve Clarity
    model: anthropic/claude-sonnet-5.5
    prompt: >
      Rewrite the selected text to improve clarity and readability.
      Preserve the meaning. Return only the rewritten text.
  - id: concise
    label: Make Concise
    model: openai/gpt-6.2-sol
    prompt: >
      Reduce unnecessary wording while preserving all essential information.
      Return only the rewritten text.
  - id: academic
    label: Academic Rewrite
    model: anthropic/claude-opus-5.5
    prompt: >
      Rewrite the selected text using a formal academic writing style.
      Preserve the meaning. Return only the rewritten text.
  - id: spanish
    label: Translate to Spanish
    model: anthropic/claude-sonnet-5.5
    prompt: >
      Translate the selected text into Spanish. Return only the translation.
  - id: htmltable
    label: Convert Table to HTML
    model: openai/gpt-6.2-sol
    prompt: >
      Convert this Markdown table into one HTML table. Keep every cell's text,
      links, emphasis, and alignment. Put the header row in thead and the
      remaining rows in tbody. Return only the table element. Do not wrap it
      in a code fence or add any explanation.
"#;

/// Name of the variable that moves Maid's settings to another folder.
const CONFIG_DIR_VAR: &str = "MAID_CONFIG_DIR";

/// How many parent folders above the Maid binary to search for a project
/// `config/` folder. The release binary sits at `src-tauri/target/release/maid`,
/// three levels below the project root.
const PROJECT_SEARCH_DEPTH: usize = 6;

/// The folder that holds `config.yaml`, `.env`, the AI log, and the recent-files
/// list. Always a project-local `config/` folder — never `~/.config/Maid`.
/// Chosen in this order:
/// 1. `MAID_CONFIG_DIR`, when set (what `maid.sh` does)
/// 2. a `config/` folder found by walking up from the Maid binary
/// 3. `config/` next to the binary itself (created on first use)
///
/// The working directory when Maid was launched does not matter. Paths are
/// taken from the environment or from the binary's location, not from cwd.
pub fn config_dir() -> PathBuf {
    folder_from(std::env::var(CONFIG_DIR_VAR).ok().as_deref())
        .or_else(config_dir_beside_binary)
        .unwrap_or_else(config_dir_next_to_binary)
}

/// The folder named by the variable's value, or none when it is unset or blank.
fn folder_from(value: Option<&str>) -> Option<PathBuf> {
    let value = value.map(str::trim).filter(|value| !value.is_empty())?;
    Some(expand_home(value))
}

/// Walk up from the running binary looking for a project `config/` folder.
/// That lets a moved copy of Maid keep using its own settings without
/// `MAID_CONFIG_DIR`, as long as the binary still sits somewhere under the
/// project tree (the usual `src-tauri/target/.../maid` layout).
fn config_dir_beside_binary() -> Option<PathBuf> {
    config_dir_near(&std::env::current_exe().ok()?)
}

fn config_dir_near(exe: &Path) -> Option<PathBuf> {
    let mut dir = exe.parent()?.to_path_buf();
    for _ in 0..PROJECT_SEARCH_DEPTH {
        let candidate = dir.join("config");
        if is_project_config_dir(&candidate) {
            return Some(candidate);
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

/// A project config folder has `config.yaml` or the committed example file.
fn is_project_config_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("config.yaml").is_file() || dir.join("config.example.yaml").is_file())
}

/// Last resort when the binary is not under a project tree: `config/` beside it.
fn config_dir_next_to_binary() -> PathBuf {
    match std::env::current_exe().ok().as_ref().and_then(|exe| exe.parent()) {
        Some(parent) => parent.join("config"),
        None => PathBuf::from("config"),
    }
}

pub fn config_path() -> PathBuf {
    config_dir().join("config.yaml")
}

pub fn env_file_path() -> PathBuf {
    config_dir().join(".env")
}

/// Load the `.env` file from the config folder into the process environment.
/// A variable that is already set is left unchanged.
pub fn load_env_file() {
    let Ok(text) = fs::read_to_string(env_file_path()) else {
        return;
    };
    for (key, value) in parse_env_file(&text) {
        if std::env::var(&key).ok().is_some_and(|existing| !existing.is_empty()) {
            continue;
        }
        std::env::set_var(key, value);
    }
}

fn parse_env_file(text: &str) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    for raw in text.lines() {
        let line = raw.trim().trim_start_matches('\u{feff}');
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line = line.strip_prefix("export ").unwrap_or(line).trim();
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if key.is_empty() || key.contains(char::is_whitespace) {
            continue;
        }
        pairs.push((key.to_string(), unquote(value.trim())));
    }
    pairs
}

fn unquote(value: &str) -> String {
    let bytes = value.as_bytes();
    if bytes.len() >= 2 {
        let quote = bytes[0];
        if (quote == b'\'' || quote == b'"') && bytes[bytes.len() - 1] == quote {
            return value[1..value.len() - 1].to_string();
        }
    }
    value.to_string()
}

/// Where the recent-files list is kept: the same project-local `config/` folder.
pub fn data_dir() -> PathBuf {
    config_dir()
}

/// The log `maid.sh --dev` keeps for the Vite dev server. It sits in the project
/// folder, one level above the config folder.
pub fn vite_log_path() -> Option<PathBuf> {
    Some(config_dir().parent()?.join(".maid-vite.log"))
}

fn vite_log_from(value: Option<&str>) -> Option<PathBuf> {
    let folder = folder_from(value)?;
    Some(folder.parent()?.join(".maid-vite.log"))
}

fn base_dir() -> directories::BaseDirs {
    directories::BaseDirs::new().expect("home directory")
}

pub fn load_config() -> Result<(Config, String), String> {
    let path = config_path();
    if !path.exists() {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&path, DEFAULT_YAML).map_err(|e| e.to_string())?;
    }
    let yaml = fs::read_to_string(&path).map_err(|e| format!("read {}: {e}", path.display()))?;
    let mut config: Config = serde_yaml::from_str(&yaml)
        .map_err(|e| format!("parse {}: {e}", path.display()))?;
    if config.ai_commands.is_empty() {
        config.ai_commands = default_ai_commands();
    }
    Ok((config, yaml))
}

/// Color themes shipped with Maid. A file of the same name in `theme_dir` wins.
/// Prefers the `themes/` folder beside the project's config folder, so a moved
/// copy of Maid still finds them. Falls back to the path recorded at build time.
pub fn bundled_theme_dir() -> PathBuf {
    let beside = config_dir().join("..").join("themes");
    if beside.is_dir() {
        return beside;
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../themes")
}

pub fn list_css(theme_dir: &str) -> Vec<String> {
    let mut names = Vec::new();
    let Ok(entries) = fs::read_dir(theme_dir) else {
        return names;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.to_ascii_lowercase().ends_with(".css") {
            names.push(name.to_string());
        }
    }
    names.sort();
    names
}

/// Folders of extra `.css` themes, separated by `;` or `,`. A path with no
/// folder in front of it is read from the config folder, and `~` is the home
/// directory. Blank entries are skipped.
pub fn theme_dirs(setting: &str) -> Vec<PathBuf> {
    setting
        .split([';', ','])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(resolve_config_path)
        .collect()
}

/// Add the `.css` names of one folder to `groups`, skipping names already
/// collected from an earlier folder. A folder with nothing to add makes no group.
fn push_theme_dir(dir: &Path, groups: &mut Vec<Vec<String>>, seen: &mut Vec<String>) {
    let mut names = Vec::new();
    for name in list_css(&dir.to_string_lossy()) {
        if seen.iter().any(|existing| existing.eq_ignore_ascii_case(&name)) {
            continue;
        }
        seen.push(name.clone());
        names.push(name);
    }
    if !names.is_empty() {
        groups.push(names);
    }
}

/// Themes grouped by folder, in the order the folders are listed, with the
/// bundled color themes as the last group. A file name from an earlier folder
/// hides a file of the same name in a later one.
pub fn theme_groups(dirs: &[PathBuf]) -> Vec<Vec<String>> {
    let mut groups = Vec::new();
    let mut seen = Vec::new();
    for dir in dirs {
        push_theme_dir(dir, &mut groups, &mut seen);
    }
    push_theme_dir(&bundled_theme_dir(), &mut groups, &mut seen);
    groups
}

fn theme_file_in(dir: &Path, name: &str) -> Option<PathBuf> {
    let direct = dir.join(name);
    if direct.is_file() {
        return Some(direct);
    }
    let with_ext = dir.join(format!("{name}.css"));
    if with_ext.is_file() {
        return Some(with_ext);
    }
    None
}

/// Find a theme by name, folder by folder in the listed order, then the
/// bundled color themes.
pub fn resolve_theme_file(dirs: &[PathBuf], name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("invalid theme name".into());
    }
    for dir in dirs {
        if let Some(path) = theme_file_in(dir, name) {
            return Ok(path);
        }
    }
    if let Some(path) = theme_file_in(&bundled_theme_dir(), name) {
        return Ok(path);
    }
    Err(format!("theme not found: {name}"))
}

pub fn load_recent() -> Vec<PathBuf> {
    let path = data_dir().join("recent.json");
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<String>>(&text)
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .take(15)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{ai_menu_label, model_cost_marks};
    use std::path::{Path, PathBuf};

    #[test]
    fn config_folder_comes_from_the_variable_when_it_is_set() {
        assert_eq!(super::folder_from(Some("/srv/maid/config")), Some(PathBuf::from("/srv/maid/config")));
        assert_eq!(super::folder_from(Some("  /srv/maid/config \n")), Some(PathBuf::from("/srv/maid/config")));
        assert_eq!(super::folder_from(Some("")), None);
        assert_eq!(super::folder_from(Some("   ")), None);
        assert_eq!(super::folder_from(None), None);
    }

    #[test]
    fn the_vite_log_is_in_the_project_folder_above_the_config_folder() {
        assert_eq!(
            super::vite_log_from(Some("/srv/maid/config")),
            Some(PathBuf::from("/srv/maid/.maid-vite.log"))
        );
        assert_eq!(super::vite_log_from(None), None);
        assert_eq!(super::vite_log_from(Some("")), None);
    }

    #[test]
    fn a_config_folder_above_the_binary_is_found() {
        let root = std::env::temp_dir().join(format!("maid-proj-{}", std::process::id()));
        let config = root.join("config");
        let exe_dir = root.join("src-tauri").join("target").join("release");
        std::fs::create_dir_all(&config).unwrap();
        std::fs::create_dir_all(&exe_dir).unwrap();
        std::fs::write(config.join("config.example.yaml"), "theme_dir: \"\"\n").unwrap();
        let exe = exe_dir.join("maid");
        std::fs::write(&exe, "").unwrap();
        assert_eq!(super::config_dir_near(&exe), Some(config.clone()));
        // Under the project tree, a binary still finds that same config folder.
        assert_eq!(super::config_dir_near(&root.join("elsewhere").join("maid")), Some(config));
        // Outside the project tree, there is nothing to find.
        let outside = std::env::temp_dir().join(format!("maid-outside-{}", std::process::id()));
        std::fs::create_dir_all(&outside).unwrap();
        assert_eq!(super::config_dir_near(&outside.join("maid")), None);
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn a_bare_file_name_is_kept_in_the_config_folder() {
        let dir = Path::new("/srv/maid/config");
        assert_eq!(super::resolve_in(dir, Path::new("ai_log.csv")), PathBuf::from("/srv/maid/config/ai_log.csv"));
        assert_eq!(super::resolve_in(dir, Path::new("/var/log/ai.csv")), PathBuf::from("/var/log/ai.csv"));
    }

    #[test]
    fn an_empty_theme_folder_finds_nothing() {
        assert_eq!(super::theme_file_in(Path::new("/no/such/theme/dir"), "night.css"), None);
    }

    #[test]
    fn the_example_config_matches_the_default_config() {
        assert_eq!(
            super::DEFAULT_YAML,
            include_str!("../../config/config.example.yaml"),
            "config/config.example.yaml must equal DEFAULT_YAML"
        );
    }

    #[test]
    fn menu_label_drops_provider_and_marks_cost() {
        assert_eq!(
            ai_menu_label("Spell and Grammar Check", "anthropic/claude-haiku-5.5"),
            "Spell and Grammar Check (claude-haiku-5.5) $"
        );
        assert_eq!(
            ai_menu_label("Make Concise", "openai/gpt-6.2-sol"),
            "Make Concise (gpt-6.2-sol) $$$"
        );
        assert_eq!(model_cost_marks("anthropic/claude-opus-5.5"), "$$$$");
        assert_eq!(model_cost_marks("anthropic/claude-sonnet-5.5"), "$$$");
        assert_eq!(model_cost_marks("qwen/qwen4-max"), "$$");
    }

    #[test]
    fn office_export_commands_default_to_pandoc() {
        let cfg: super::Config = serde_yaml::from_str("theme_dir: /tmp\n").unwrap();
        assert!(cfg.export.docx.contains("-t docx"));
        assert!(cfg.export.docx.contains("{resource_path}"));
        assert!(cfg.export.odt.contains("-t odt"));
        assert_eq!(cfg.export.docx, super::default_docx_command());
        assert_eq!(cfg.export.odt, super::default_odt_command());
    }

    #[test]
    fn editor_margins_default_to_30px() {
        let cfg: super::Config = serde_yaml::from_str("theme_dir: /tmp\n").unwrap();
        assert_eq!(cfg.editor.margin_left, "30px");
        assert_eq!(cfg.editor.margin_right, "30px");
        assert_eq!(super::css_size(&cfg.editor.max_width, "none"), "none");
        assert_eq!(super::css_size("1cm", "30px"), "1cm");
        assert_eq!(super::css_size("40rem", "none"), "40rem");
        assert_eq!(super::css_size("1in;color:red", "30px"), "30px");
    }

    #[test]
    fn local_model_matches_the_listed_name() {
        let local = vec!["qwen3:4b".into(), " gemma4:latest ".into()];
        assert!(super::is_local_model("qwen3:4b", &local));
        assert!(super::is_local_model("gemma4:latest", &local));
        assert!(!super::is_local_model("anthropic/claude-haiku-5.5", &local));
        assert!(!super::is_local_model("qwen3:latest", &local));
    }

    #[test]
    fn bundled_color_themes_are_listed() {
        let groups = super::theme_groups(&[]);
        let names: Vec<&String> = groups.iter().flatten().collect();
        assert!(names.iter().any(|name| *name == "night.css"));
        assert!(names.iter().any(|name| *name == "parchment.css"));
        let path = super::resolve_theme_file(&[], "night.css").unwrap();
        assert!(path.ends_with("themes/night.css"));
    }

    #[test]
    fn theme_dir_overrides_a_bundled_theme() {
        let dir = std::env::temp_dir().join(format!("maid-themes-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("night.css"), "body { color: red; }").unwrap();
        let groups = super::theme_groups(&[dir.clone()]);
        assert_eq!(
            groups
                .iter()
                .flatten()
                .filter(|name| *name == "night.css")
                .count(),
            1
        );
        let path = super::resolve_theme_file(&[dir.clone()], "night.css").unwrap();
        assert_eq!(path, dir.join("night.css"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn theme_folders_are_listed_in_order_one_group_each() {
        let first = std::env::temp_dir().join(format!("maid-themes-a-{}", std::process::id()));
        let second = std::env::temp_dir().join(format!("maid-themes-b-{}", std::process::id()));
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        std::fs::write(first.join("alpha.css"), "").unwrap();
        std::fs::write(first.join("beta.css"), "").unwrap();
        // Same name as a file in the first folder: the first folder wins.
        std::fs::write(second.join("beta.css"), "").unwrap();
        std::fs::write(second.join("gamma.css"), "").unwrap();
        let groups = super::theme_groups(&[first.clone(), second.clone()]);
        // Two configured folders, then the bundled themes as the last group.
        assert_eq!(groups.len(), 3);
        assert_eq!(groups[0], vec!["alpha.css".to_string(), "beta.css".to_string()]);
        assert_eq!(groups[1], vec!["gamma.css".to_string()]);
        assert!(groups[2].iter().any(|name| name == "night.css"));
        let path = super::resolve_theme_file(&[first.clone(), second.clone()], "beta.css").unwrap();
        assert_eq!(path, first.join("beta.css"));
        let _ = std::fs::remove_dir_all(&first);
        let _ = std::fs::remove_dir_all(&second);
    }

    #[test]
    fn the_theme_setting_holds_several_folders() {
        let dirs = super::theme_dirs(" ~/one ;, /tmp/two ,, ");
        assert_eq!(dirs.len(), 2);
        assert!(dirs[0].ends_with("one"));
        assert_eq!(dirs[1], PathBuf::from("/tmp/two"));
        assert!(super::theme_dirs("").is_empty());
        assert!(super::theme_dirs("  ;  ").is_empty());
    }

    #[test]
    fn parses_a_quoted_env_file() {
        let pairs = super::parse_env_file(
            "\n# comment\nexport OPENROUTER_API_KEY='abc'\nNAME=\"two words\"\nPLAIN=value\n",
        );
        assert_eq!(
            pairs,
            vec![
                ("OPENROUTER_API_KEY".into(), "abc".into()),
                ("NAME".into(), "two words".into()),
                ("PLAIN".into(), "value".into()),
            ]
        );
    }
}

pub fn save_recent(recent: &[PathBuf]) {
    let dir = data_dir();
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let names: Vec<String> = recent.iter().map(|p| p.display().to_string()).collect();
    if let Ok(text) = serde_json::to_string_pretty(&names) {
        let _ = fs::write(dir.join("recent.json"), text);
    }
}
