import type { AppConfig, HostBridge, MenuAction } from './types'

/**
 * TestBridge: pure-browser host used by the verification harness and any
 * browser-only development. Keeps state in memory. No Tauri involvement.
 */
export class TestBridge implements HostBridge {
  readonly id = 'test'
  private files = new Map<string, string>()
  private recents: string[] = []

  async readFile(path: string): Promise<string> {
    const content = this.files.get(path)
    if (content === undefined) throw new Error(`file not found: ${path}`)
    return content
  }

  async writeFile(path: string, content: string): Promise<void> {
    this.files.set(path, content)
  }

  async openFileDialog(): Promise<string | null> {
    return null
  }

  async saveFileDialog(defaultName: string): Promise<string | null> {
    return defaultName
  }

  async getRecentFiles(): Promise<string[]> {
    return [...this.recents]
  }

  async pushRecentFile(path: string): Promise<void> {
    this.recents = [path, ...this.recents.filter((p) => p !== path)].slice(0, 20)
  }

  async exportPdf(): Promise<void> {
    throw new Error('PDF export requires the desktop host (pandoc/weasyprint)')
  }

  async exportHtml(): Promise<void> {
    throw new Error('HTML export requires the desktop host (pandoc)')
  }

  async loadConfig(): Promise<string | null> {
    return null
  }

  async saveConfig(): Promise<void> {}

  async listThemes(): Promise<string[]> {
    return []
  }

  async readTheme(): Promise<string> {
    return ''
  }

  async getAppConfig(): Promise<AppConfig> {
    return {
      themeDir: '',
      defaultTheme: '',
      model: '',
      aiCommands: [],
      marginLeft: '30px',
      marginRight: '30px',
      maxWidth: 'none',
    }
  }

  async setTitle(title: string): Promise<void> {
    document.title = title
  }

  async focusWindow(): Promise<void> {
    window.focus()
  }

  async restart(): Promise<void> {
    window.location.reload()
  }

  async onMenuAction(_handler: (action: MenuAction) => void): Promise<() => void> {
    return () => {}
  }

  async takeLaunchFile(): Promise<null> {
    return null
  }

  async writeClipboard(text: string): Promise<void> {
    await navigator.clipboard.writeText(text)
  }

  async pasteClipboardImage(): Promise<string> {
    throw new Error('Image paste requires the desktop host')
  }

  async aiRun(): Promise<{ ok: false; error: string }> {
    return { ok: false, error: 'AI requires the desktop host (OpenRouter)' }
  }
}
