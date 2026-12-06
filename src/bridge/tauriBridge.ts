import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
  LogFile,
  AppConfig,
  HostBridge,
  AiRunRequest,
  AiRunResult,
  MenuAction,
  OpenDialogOptions,
  PdfExportOptions,
} from './types'

/**
 * TauriBridge — maps HostBridge capabilities onto Tauri IPC commands.
 *
 * The Rust side implements matching #[tauri::command] handlers. Keeping all
 * IPC in this single file is what makes the frontend portable: swapping the
 * desktop shell only requires a new bridge, not editor changes.
 */
export class TauriBridge implements HostBridge {
  readonly id = 'tauri'

  readFile(path: string): Promise<string> {
    return invoke<string>('read_file', { path })
  }

  writeFile(path: string, content: string): Promise<void> {
    return invoke('write_file', { path, content })
  }

  async openFileDialog(options?: OpenDialogOptions): Promise<string | null> {
    return invoke<string | null>('open_file_dialog', {
      title: options?.title ?? 'Open',
      extensions: options?.extensions ?? ['md', 'markdown', 'txt'],
      defaultPath: options?.defaultPath ?? null,
    })
  }

  async saveFileDialog(
    defaultName: string,
    kind: 'markdown' | 'pdf' | 'html' | 'docx' | 'odt' = 'markdown',
    directory?: string,
  ): Promise<string | null> {
    return invoke<string | null>('save_file_dialog', { defaultName, kind, directory })
  }

  async getRecentFiles(): Promise<string[]> {
    return invoke<string[]>('get_recent_files')
  }

  async pushRecentFile(path: string): Promise<void> {
    await invoke('push_recent_file', { path })
  }

  async exportPdf(markdown: string, options: PdfExportOptions): Promise<void> {
    await invoke('export_pdf', { markdown, options })
  }

  async exportHtml(markdown: string, options: PdfExportOptions): Promise<void> {
    await invoke('export_html', { markdown, options })
  }

  async exportDocx(markdown: string, options: PdfExportOptions): Promise<void> {
    await invoke('export_docx', { markdown, options })
  }

  async exportOdt(markdown: string, options: PdfExportOptions): Promise<void> {
    await invoke('export_odt', { markdown, options })
  }

  async loadConfig(): Promise<string | null> {
    return invoke<string | null>('load_config')
  }

  async saveConfig(yaml: string): Promise<void> {
    await invoke('save_config', { yaml })
  }

  async listThemes(): Promise<string[]> {
    return invoke<string[]>('list_themes')
  }

  readTheme(name: string): Promise<string> {
    return invoke<string>('read_theme', { name })
  }

  getAppConfig(): Promise<AppConfig> {
    return invoke<AppConfig>('get_app_config')
  }

  async setTitle(title: string): Promise<void> {
    await invoke('set_window_title', { title })
  }

  async focusWindow(): Promise<void> {
    await invoke('focus_window')
  }

  async restart(path: string | null): Promise<void> {
    await invoke('restart_app', { path })
  }

  async onMenuAction(handler: (action: MenuAction) => void): Promise<() => void> {
    return listen<MenuAction>('menu-action', (event) => handler(event.payload))
  }

  takeLaunchFile(): Promise<{ path: string; content: string } | null> {
    return invoke<{ path: string; content: string } | null>('take_launch_file')
  }

  async writeClipboard(text: string): Promise<void> {
    await invoke('write_clipboard', { text })
  }

  pasteClipboardImage(documentPath: string): Promise<string> {
    return invoke<string>('paste_clipboard_image', { documentPath })
  }

  async aiRun(request: AiRunRequest): Promise<AiRunResult> {
    return invoke<AiRunResult>('ai_run', { request })
  }

  readAiLog(): Promise<LogFile> {
    return invoke<LogFile>('read_ai_log')
  }

  readViteLog(): Promise<LogFile> {
    return invoke<LogFile>('read_vite_log')
  }
}
