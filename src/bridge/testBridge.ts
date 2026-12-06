import type { AppConfig, HostBridge, LogFile, MenuAction } from './types'

const SAMPLE_VITE_LOG = [
  '> maid@0.1.0 dev',
  '> vite',
  '',
  '  VITE v6.4.6  ready in 312 ms',
  '',
  '  ➜  Local:   http://127.0.0.1:5173/',
].join('\n')

const SAMPLE_AI_LOG = [
  'timestamp_utc,command,model,query,status,error,input_chars,prompt_tokens,completion_tokens,cost_usd',
  '2026-11-29T14:51:49Z,Custom,z-ai/glm-5.3-flash,"remove all references to Typora\n\nReturn only the resulting text, with no preamble or commentary.",ok,,23869,5197,5933,0.00255514446',
  '2026-11-29T15:02:10Z,Spell and Grammar Check,anthropic/claude-haiku-5.5,"Correct spelling, grammar, and punctuation.",ok,,812,260,240,0.00038',
  '2026-11-29T15:05:41Z,Translate to Spanish,openai/gpt-6.2-sol,Translate the selected text into Spanish.,error,"OpenRouter request failed: 402 Payment Required",1200,,,',
  '',
].join('\n')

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

  async exportDocx(): Promise<void> {
    throw new Error('Word export requires the desktop host (pandoc)')
  }

  async exportOdt(): Promise<void> {
    throw new Error('ODT export requires the desktop host (pandoc)')
  }

  private yaml = '# Sample settings for the browser test host.\ntheme_dir: ""\nai_log: ai_log.csv\n'

  async loadConfig(): Promise<string | null> {
    return this.yaml
  }

  async saveConfig(yaml: string): Promise<void> {
    if (yaml.includes('\t')) throw new Error('Not saved. YAML cannot use tab characters.')
    this.yaml = yaml
  }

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
      configPath: '(browser test host)/config.yaml',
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

  /** A fixed sample, so the AI log window can be tried in a browser. */
  async readAiLog(): Promise<LogFile> {
    return { path: '(browser test host)/ai_log.csv', text: SAMPLE_AI_LOG }
  }

  /** A fixed sample, so the Vite log window can be tried in a browser. */
  async readViteLog(): Promise<LogFile> {
    return { path: '(browser test host)/.maid-vite.log', text: SAMPLE_VITE_LOG }
  }
}
