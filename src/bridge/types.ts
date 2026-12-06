/**
 * HostBridge — the ONLY seam between the frontend editor and whatever
 * desktop shell hosts it (Tauri today, a Chromium-based shell tomorrow).
 *
 * The editor core must never import from the host; the host injects itself
 * here at bootstrap. Migrating to Electron/wails/etc. means implementing
 * this interface in one new file and registering it — nothing else changes.
 */

export interface PdfExportOptions {
  /** Output file path. */
  outputPath: string
  /** Name of the active theme (CSS file stem) to embed in the export. */
  theme?: string
  /** Page size, e.g. "A4" or "Letter". */
  pageSize?: string
  /** Margins in CSS units, e.g. "2cm". */
  margin?: string
  /** Directory of the open document. Pandoc searches it for pictures. */
  baseDir?: string
}

export interface AiRunRequest {
  /** Stable id of the command from config (e.g. "improve-clarity"). */
  commandId: string
  /** The prompt text resolved from config. */
  prompt: string
  /** Selected text, or the full document when nothing is selected. */
  text: string
  /** Optional per-command model override. */
  model?: string
  /** Open document. The host adds the nearest `.maid` file at or above this path. */
  path?: string
}

export interface AiRunResult {
  ok: boolean
  /** Generated replacement text (when ok). */
  text?: string
  error?: string
}

export interface OpenDialogOptions {
  title?: string
  /** Glob-ish filters, e.g. ["md", "markdown", "txt"]. */
  extensions?: string[]
  /** Directory to start in. */
  defaultPath?: string
}

export interface AiCommand {
  id: string
  label: string
  prompt: string
  model?: string | null
}

export interface AppConfig {
  themeDir: string
  defaultTheme: string
  model: string
  aiCommands: AiCommand[]
  /** CSS length from the left edge of the window to the text. */
  marginLeft: string
  /** CSS length from the text to the right edge of the window. */
  marginRight: string
  /** CSS length that caps the page. `none` lets the page grow with the window. */
  maxWidth: string
  /** Full path of `config.yaml`, shown in the settings window. */
  configPath: string
}

/** A log file as the host read it. `text` is empty when nothing is logged yet. */
export interface LogFile {
  path: string
  text: string
}

/** Payload emitted by the desktop menu. The editor never sees the host API. */
export interface MenuAction {
  id: string
  path?: string
  content?: string
  css?: string
}

export interface HostBridge {
  /** Identifier of the active host, for diagnostics. */
  readonly id: string

  // -- File management ------------------------------------------------------
  readFile(path: string): Promise<string>
  writeFile(path: string, content: string): Promise<void>
  openFileDialog(options?: OpenDialogOptions): Promise<string | null>
  saveFileDialog(
    defaultName: string,
    kind?: 'markdown' | 'pdf' | 'html' | 'docx' | 'odt',
    directory?: string,
  ): Promise<string | null>
  /** Recently opened files, most recent first. Host persists this list. */
  getRecentFiles(): Promise<string[]>
  pushRecentFile(path: string): Promise<void>

  // -- Export ---------------------------------------------------------------
  exportPdf(markdown: string, options: PdfExportOptions): Promise<void>
  exportHtml(markdown: string, options: PdfExportOptions): Promise<void>
  /** Word `.docx`, via the `export.docx` command. */
  exportDocx(markdown: string, options: PdfExportOptions): Promise<void>
  /** OpenDocument `.odt`, via the `export.odt` command. */
  exportOdt(markdown: string, options: PdfExportOptions): Promise<void>

  // -- Configuration --------------------------------------------------------
  /** Load the YAML config as raw text; frontend parses/validates it. */
  loadConfig(): Promise<string | null>
  /** Check and save the YAML. Rejects with a readable message when it is not valid. */
  saveConfig(yaml: string): Promise<void>
  listThemes(): Promise<string[]>
  readTheme(name: string): Promise<string>
  getAppConfig(): Promise<AppConfig>
  setTitle(title: string): Promise<void>
  /** Return keyboard focus to this window after a modal dialog. */
  focusWindow(): Promise<void>
  /** Quit and start Maid again. `path` is opened in the new process when set. */
  restart(path: string | null): Promise<void>
  /** Desktop menu events. The returned function stops listening. */
  onMenuAction(handler: (action: MenuAction) => void): Promise<() => void>
  /**
   * File passed on the command line, if any. The host returns it once.
   * A later launch of the same app arrives through `onMenuAction` instead.
   */
  takeLaunchFile(): Promise<{ path: string; content: string } | null>
  /** Put plain text on the system clipboard. Used by Edit → Copy and Cut. */
  writeClipboard(text: string): Promise<void>
  /**
   * Save the clipboard image next to the open document.
   * Returns a path relative to that document, such as `images/paste-1.png`.
   */
  pasteClipboardImage(documentPath: string): Promise<string>

  // -- AI -------------------------------------------------------------------
  aiRun(request: AiRunRequest): Promise<AiRunResult>
  /** The AI log as CSV text. Rejects with a message when the log is turned off. */
  readAiLog(): Promise<LogFile>
  /**
   * The end of `.maid-vite.log`, the dev server's log. Rejects with a message
   * when Maid was not started by `maid.sh`.
   */
  readViteLog(): Promise<LogFile>
}
