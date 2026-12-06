import type { AppConfig, HostBridge, MenuAction } from '../bridge/types'
import type { MaidEditor } from '../editor/createEditor'
import { commentsForExport } from '../editor/comment'
import { deleteEditorSelection, editorSelectionText, imageMarkup, insertMarkup, insertPlainText, runEditorCommand } from '../editor/commands'
import { refreshEditorImages, setDocumentDirectory } from '../editor/htmlRender'
import { openFindReplace } from './findReplace'
import { askForPrompt, CUSTOM_PROMPT_SUFFIX } from './aiPrompt'
import { reviewAiEdit } from './aiReview'
import { openConfigEditor } from './configEditor'
import { showAiLog, showViteLog } from './logViews'
import { installStatusBar, visibleText, type StatusBar } from './statusBar'
import { onZoom, zoomBy } from './zoom'
import postStyle from '../styles/post-style.css?inline'

const EMPTY_DOC = ''
/** How often Auto-Reload reads the open file. */
const RELOAD_INTERVAL_MS = 400

/**
 * What to do with a fresh read of the open file.
 * The first read after watching starts is only a baseline, so turning the
 * option on does not replace the document. A later read that differs from
 * both that baseline and the editor is loaded.
 */
export function reloadDecision(
  baseline: string | null,
  disk: string,
  editor: string,
): 'baseline' | 'load' | 'keep' {
  if (baseline == null) return 'baseline'
  if (disk === baseline || disk === editor) return 'keep'
  return 'load'
}

export async function startSession(bridge: HostBridge, maidEditor: MaidEditor): Promise<void> {
  const session = new Session(bridge, maidEditor)
  try {
    const launched = await bridge.takeLaunchFile()
    if (launched) {
      maidEditor.setMarkdown(launched.content)
      session.path = launched.path
    }
  } catch (err) {
    window.alert(err instanceof Error ? err.message : String(err))
  }
  session.markSaved(maidEditor.getMarkdown())

  let config: AppConfig = {
    themeDir: '',
    defaultTheme: '',
    model: '',
    aiCommands: [],
    marginLeft: '30px',
    marginRight: '30px',
    maxWidth: 'none',
    configPath: '',
  }
  try {
    config = await bridge.getAppConfig()
    applyEditorLayout(config)
    if (config.defaultTheme) {
      const css = await bridge.readTheme(config.defaultTheme)
      applyTheme(css)
      session.theme = config.defaultTheme
    } else {
      applyPostStyle()
    }
  } catch (err) {
    console.error('[maid] config', err)
  }

  maidEditor.onChange((markdown) => session.noteChange(markdown))
  document.addEventListener('selectionchange', () => session.refreshStatus())
  await bridge.onMenuAction((action) => {
    void session.onMenu(action, config).catch((err: unknown) => {
      window.alert(err instanceof Error ? err.message : String(err))
    })
  })
}

function applyEditorLayout(config: AppConfig) {
  const root = document.documentElement
  root.style.setProperty('--maid-margin-left', config.marginLeft || '30px')
  root.style.setProperty('--maid-margin-right', config.marginRight || '30px')
  root.style.setProperty('--maid-max-width', config.maxWidth || 'none')
}

function applyPostStyle() {
  let post = document.getElementById('maid-post') as HTMLStyleElement | null
  if (!post) {
    post = document.createElement('style')
    post.id = 'maid-post'
    post.textContent = postStyle
  }
  document.head.appendChild(post)
}

function applyTheme(css: string) {
  let style = document.getElementById('maid-theme') as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = 'maid-theme'
    document.head.appendChild(style)
  }
  style.textContent = css
  document.documentElement.classList.toggle('maid-themed', css.trim().length > 0)
  applyPostStyle()
}

class Session {
  path: string | null = null
  theme = ''
  private saved = ''
  private current = ''
  private dirty = false
  private autoReload = false
  /** Last text read from the open file. Null until the first read after watching starts. */
  private disk: string | null = null
  private reloadTimer: number | null = null
  /** Bumped when the watched file changes, so a read already in flight is ignored. */
  private reloadTicket = 0
  private status: StatusBar

  constructor(
    private bridge: HostBridge,
    private maidEditor: MaidEditor,
  ) {
    this.status = installStatusBar()
    onZoom((level) => this.status.setZoom(level))
  }

  markSaved(markdown: string) {
    this.saved = markdown
    this.current = markdown
    this.dirty = false
    setDocumentDirectory(this.path)
    this.refreshStatus()
    refreshEditorImages(this.maidEditor.getView().dom)
    void this.refreshTitle()
  }

  noteChange(markdown: string) {
    this.current = markdown
    const dirty = markdown !== this.saved
    const flipped = dirty !== this.dirty
    this.dirty = dirty
    this.refreshStatus()
    if (flipped) void this.refreshTitle()
  }

  refreshStatus() {
    const { text, selected } = visibleText(this.maidEditor, this.current)
    this.status.setSaved(!this.dirty)
    this.status.setCounts(text, selected)
  }

  async onMenu(action: MenuAction, config: AppConfig): Promise<void> {
    if (action.css != null) {
      applyTheme(action.css)
      if (action.path) this.theme = action.path
    }
    if (action.id === 'error' && action.content) {
      window.alert(action.content)
      return
    }
    if (action.id === 'file-opened' && action.content != null) {
      if (!(await this.confirmDiscard())) return
      this.path = action.path ?? null
      this.maidEditor.setMarkdown(action.content)
      this.markSaved(this.maidEditor.getMarkdown())
      this.watchDisk()
      return
    }
    if (action.id === 'file-new') {
      if (!(await this.confirmDiscard())) return
      this.path = null
      this.maidEditor.setMarkdown(EMPTY_DOC)
      this.markSaved(this.maidEditor.getMarkdown())
      this.watchDisk()
      return
    }
    if (action.id === 'file-auto-reload') {
      this.autoReload = action.content !== '0'
      this.watchDisk()
      return
    }
    if (action.id === 'file-save') {
      await this.save(false)
      return
    }
    if (action.id === 'file-save-as') {
      await this.save(true)
      return
    }
    if (action.id === 'file-export-html') {
      await this.exportHtml()
      return
    }
    if (action.id === 'file-export-pdf') {
      await this.exportPdf()
      return
    }
    if (action.id === 'file-export-docx') {
      await this.exportAs('docx')
      return
    }
    if (action.id === 'file-export-odt') {
      await this.exportAs('odt')
      return
    }
    if (action.id === 'view-zoom-in') {
      zoomBy(1)
      return
    }
    if (action.id === 'view-zoom-out') {
      zoomBy(-1)
      return
    }
    if (action.id === 'help-restart') {
      await this.restart()
      return
    }
    if (action.id === 'file-edit-config') {
      await openConfigEditor({
        bridge: this.bridge,
        path: config.configPath,
        restart: () => this.restart(),
      })
      return
    }
    if (action.id === 'file-ai-log') {
      showAiLog(await this.bridge.readAiLog())
      return
    }
    if (action.id === 'file-vite-log') {
      showViteLog(await this.bridge.readViteLog())
      return
    }
    if (action.id === 'view-spell-check') {
      const on = action.content !== '0'
      this.maidEditor.spell.setEnabled(on)
      return
    }
    if (action.id === 'view-comments') {
      document.body.classList.toggle('maid-comments-off', action.content === '0')
      return
    }
    if (action.id === 'para-comment' || action.id === 'para-comment-delete') {
      if (action.id === 'para-comment') document.body.classList.remove('maid-comments-off')
      if (this.maidEditor.isSourceMode()) this.maidEditor.toggleSourceMode()
      runEditorCommand(this.maidEditor, action.id)
      return
    }
    if (action.id === 'edit-source') {
      this.maidEditor.toggleSourceMode()
      return
    }
    if (action.id === 'edit-find') {
      if (this.maidEditor.isSourceMode()) this.maidEditor.toggleSourceMode()
      openFindReplace(this.maidEditor)
      return
    }
    if (action.id === 'edit-paste') {
      insertPlainText(this.maidEditor, action.content ?? '')
      return
    }
    if (action.id === 'edit-paste-image-md' || action.id === 'edit-paste-image-html') {
      await this.pasteImage(action.id === 'edit-paste-image-html' ? 'html' : 'markdown')
      return
    }
    if (action.id === 'edit-copy' || action.id === 'edit-cut') {
      const text = editorSelectionText(this.maidEditor)
      if (text) await this.bridge.writeClipboard(text)
      if (action.id === 'edit-cut') deleteEditorSelection(this.maidEditor)
      return
    }
    if (
      this.maidEditor.isSourceMode() &&
      (action.id.startsWith('edit-') || action.id.startsWith('fmt-') || action.id.startsWith('para-'))
    ) {
      this.maidEditor.toggleSourceMode()
    }
    if (action.id === 'ai-custom-prompt') {
      const typed = await askForPrompt()
      if (typed) {
        await reviewAiEdit(
          this.bridge,
          this.maidEditor,
          { id: 'custom', label: 'Custom', prompt: `${typed}\n\n${CUSTOM_PROMPT_SUFFIX}` },
          this.path,
        )
      }
      return
    }
    if (action.id.startsWith('ai-')) {
      const id = action.id.slice(3)
      const command = config.aiCommands.find((item) => item.id === id)
      if (!command) return
      await reviewAiEdit(this.bridge, this.maidEditor, command, this.path)
      return
    }
    runEditorCommand(this.maidEditor, action.id)
  }

  /** Restart Maid, reopening the current file. False when the user keeps working. */
  private async restart(): Promise<boolean> {
    if (!this.confirmDiscard()) return false
    await this.bridge.restart(this.path)
    return true
  }

  private confirmDiscard(): boolean {
    if (!this.dirty) return true
    return window.confirm('Discard unsaved changes?')
  }

  private async pasteImage(kind: 'markdown' | 'html'): Promise<void> {
    if (!this.path) {
      window.alert('Save the document before pasting an image.')
      return
    }
    const src = await this.bridge.pasteClipboardImage(this.path)
    setDocumentDirectory(this.path)
    insertMarkup(this.maidEditor, imageMarkup(kind, src))
    refreshEditorImages(this.maidEditor.getView().dom)
  }

  private async save(saveAs: boolean): Promise<void> {
    let path = this.path
    const pathChanged = saveAs || !path
    if (pathChanged) {
      const suggested = path?.split('/').pop() ?? 'untitled.md'
      const chosen = await this.bridge.saveFileDialog(suggested)
      if (!chosen) return
      path = chosen
      this.path = chosen
    }
    if (!path) return
    const markdown = this.maidEditor.getMarkdown()
    await this.bridge.writeFile(path, markdown)
    await this.bridge.pushRecentFile(path)
    // Drop a read that started before this write, so it cannot load the old text back.
    this.reloadTicket += 1
    this.disk = markdown
    this.markSaved(markdown)
    if (pathChanged) this.watchDisk()
  }

  /** Start or stop reading the open file. A save of our own is not a reload. */
  private watchDisk() {
    if (this.reloadTimer != null) {
      window.clearInterval(this.reloadTimer)
      this.reloadTimer = null
    }
    this.reloadTicket += 1
    this.disk = null
    if (!this.autoReload || !this.path) return
    const ticket = this.reloadTicket
    const path = this.path
    void this.bridge.readFile(path).then(
      (text) => {
        if (ticket === this.reloadTicket && this.path === path) this.disk = text
      },
      () => {},
    )
    this.reloadTimer = window.setInterval(() => {
      void this.reloadFromDisk()
    }, RELOAD_INTERVAL_MS)
  }

  private async reloadFromDisk(): Promise<void> {
    if (!this.autoReload || !this.path) return
    const ticket = this.reloadTicket
    const path = this.path
    let text: string
    try {
      text = await this.bridge.readFile(path)
    } catch {
      return
    }
    if (ticket !== this.reloadTicket || this.path !== path) return
    const decision = reloadDecision(this.disk, text, this.current)
    this.disk = text
    if (decision !== 'load') return
    this.maidEditor.setMarkdown(text)
    this.markSaved(this.maidEditor.getMarkdown())
  }

  private async exportPdf(): Promise<void> {
    await this.exportAs('pdf')
  }

  private async exportHtml(): Promise<void> {
    await this.exportAs('html')
  }

  private async exportAs(kind: 'pdf' | 'html' | 'docx' | 'odt'): Promise<void> {
    const formats = {
      pdf: { ext: '.pdf', label: 'PDF' },
      html: { ext: '.html', label: 'HTML' },
      docx: { ext: '.docx', label: 'Word' },
      odt: { ext: '.odt', label: 'ODT' },
    }
    const { ext, label } = formats[kind]
    const suggested = (this.path?.split('/').pop() ?? 'untitled.md').replace(/\.md$/i, '') + ext
    const directory = this.path?.includes('/')
      ? this.path.slice(0, this.path.lastIndexOf('/'))
      : undefined
    const outputPath = await this.bridge.saveFileDialog(suggested, kind, directory)
    if (!outputPath) return
    const options = { outputPath, theme: this.theme || undefined, baseDir: directory }
    const markdown = commentsForExport(this.maidEditor.getMarkdown())
    showExportBusy(label)
    await paintFrame()
    try {
      if (kind === 'pdf') await this.bridge.exportPdf(markdown, options)
      else if (kind === 'html') await this.bridge.exportHtml(markdown, options)
      else if (kind === 'docx') await this.bridge.exportDocx(markdown, options)
      else await this.bridge.exportOdt(markdown, options)
      hideExportBusy()
      window.alert(`Saved the ${label} file to ${outputPath}`)
      await this.bridge.focusWindow()
    } catch (err) {
      hideExportBusy()
      window.alert(`Could not export the ${label} file.\n\n${errorText(err)}`)
      await this.bridge.focusWindow()
    }
  }

  private async refreshTitle(): Promise<void> {
    const name = this.path?.split('/').pop() ?? 'Untitled'
    await this.bridge.setTitle(`${name} — Maid`)
  }
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return String(err)
}

function showExportBusy(label: string) {
  let layer = document.getElementById('export-busy')
  if (!layer) {
    layer = document.createElement('div')
    layer.id = 'export-busy'
    layer.innerHTML =
      '<div class="export-busy-card"><span class="export-spinner" aria-hidden="true"></span><span id="export-busy-label"></span></div>'
    document.body.appendChild(layer)
  }
  const text = layer.querySelector('#export-busy-label')
  if (text) text.textContent = `Exporting ${label}…`
  layer.hidden = false
}

function hideExportBusy() {
  const layer = document.getElementById('export-busy')
  if (layer) layer.hidden = true
}

function paintFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}
