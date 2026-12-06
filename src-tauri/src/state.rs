use std::path::PathBuf;
use std::sync::Mutex;

use crate::config::Config;

pub struct AppState {
    pub config: Config,
    pub config_yaml: String,
    pub recent: Vec<PathBuf>,
    /// Theme file names grouped by folder, in `theme_dir` order, bundled themes last.
    pub themes: Vec<Vec<String>>,
    pub active_theme: Option<String>,
    /// File passed on the command line, waiting for the editor to start.
    pub launch_file: Option<PathBuf>,
    pub launch_error: Option<String>,
    /// True until the editor has asked for the startup file.
    pub launch_pending: bool,
    /// Native View → Spell Check checkbox (frontend owns the checker).
    pub spell_enabled: bool,
    /// AI menu checkbox. Off at startup. When set, the nearest `.maid` file is added to the prompt.
    pub maid_prompt_enabled: bool,
    /// View → Comments. When false, comment boxes are hidden.
    pub comments_visible: bool,
    /// File → Auto-Reload. When set, a change to the open file on disk replaces the document.
    pub auto_reload: bool,
}

pub type SharedState = Mutex<AppState>;
