import { editorViewCtx, parserCtx } from '@milkdown/kit/core'
import { Slice } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'
import { getMarkdown } from '@milkdown/kit/utils'
import type { HostBridge } from '../bridge/types'
import type { MaidEditor } from '../editor/createEditor'
import { selectionCoversDocument, selectedText } from '../editor/commands'

export interface AiRequest {
  id: string
  label: string
  prompt: string
  model?: string | null
}

const TABLE_COMMAND = 'htmltable'

/** The Markdown table that contains the cursor, as a document range. */
export function tableAtCursor(view: EditorView): { from: number; to: number } | null {
  const spots = [view.state.selection.$from, view.state.selection.$to]
  for (const $pos of spots) {
    for (let depth = $pos.depth; depth > 0; depth--) {
      if ($pos.node(depth).type.name !== 'table') continue
      return { from: $pos.before(depth), to: $pos.after(depth) }
    }
  }
  return null
}

function unwrapFence(text: string): string {
  const trimmed = text.trim()
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(trimmed)
  return (fenced?.[1] ?? trimmed).trim()
}

/** Replace a document range with Markdown parsed by the editor. */
export function replaceMarkdownRange(maidEditor: MaidEditor, from: number, to: number, markdown: string): boolean {
  return maidEditor.editor.action((ctx) => {
    const parsed = ctx.get(parserCtx)(markdown)
    if (!parsed || parsed.content.size === 0) return false
    const view = ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.replace(from, to, new Slice(parsed.content, 0, 0)).scrollIntoView())
    return true
  })
}

export async function reviewAiEdit(
  bridge: HostBridge,
  maidEditor: MaidEditor,
  request: AiRequest,
  documentPath: string | null,
): Promise<void> {
  if (request.id === TABLE_COMMAND && maidEditor.isSourceMode()) maidEditor.toggleSourceMode()
  const view = maidEditor.getView()
  const table = request.id === TABLE_COMMAND ? tableAtCursor(view) : null
  if (request.id === TABLE_COMMAND && !table) {
    window.alert('Put the cursor inside a table first.')
    return
  }
  const whole = !table && selectionCoversDocument(view)
  const original = table
    ? maidEditor.editor.action(getMarkdown({ from: table.from, to: table.to }))
    : whole
      ? maidEditor.getMarkdown()
      : selectedText(view)
  if (!original.trim()) {
    window.alert(table ? 'That table is empty.' : 'There is no text to send.')
    return
  }
  const from = table?.from ?? view.state.selection.from
  const to = table?.to ?? view.state.selection.to

  const dialog = openDialog(request.label, original)
  const run = async () => {
    dialog.setBusy(true)
    const result = await bridge.aiRun({
      commandId: request.label,
      prompt: request.prompt,
      text: original,
      model: request.model || undefined,
      path: documentPath || undefined,
    })
    // The window was closed while the model worked. The call still ran and is
    // in the AI log, and the result is dropped.
    if (dialog.isClosed()) return
    dialog.setBusy(false)
    if (!result.ok || result.text == null) {
      dialog.setError(result.error ?? 'The model returned no text.')
      return
    }
    const generated = request.id === TABLE_COMMAND ? unwrapFence(result.text) : result.text
    dialog.showResult(generated, () => {
      if (table) {
        if (!replaceMarkdownRange(maidEditor, from, to, generated)) {
          dialog.setError('The result could not be inserted as a table.')
          return
        }
      } else if (whole) maidEditor.setMarkdown(generated)
      else maidEditor.getView().dispatch(maidEditor.getView().state.tr.insertText(generated, from, to))
      dialog.close()
      maidEditor.getView().focus()
    })
  }
  dialog.onRetry(run)
  await run()
}

function openDialog(title: string, original: string) {
  document.getElementById('ai-review')?.remove()
  const root = document.createElement('div')
  root.id = 'ai-review'
  root.innerHTML = `
    <div class="ai-panel" role="dialog" aria-modal="true">
      <header><strong>${escapeHtml(title)}</strong><span id="ai-status"></span></header>
      <div class="ai-columns">
        <section><h2>Original</h2><pre id="ai-original"></pre></section>
        <section>
          <h2>Generated</h2>
          <pre id="ai-generated"></pre>
          <div class="ai-busy" id="ai-busy" role="status" hidden>
            <span class="export-spinner" aria-hidden="true"></span>
            <span id="ai-busy-label"></span>
          </div>
        </section>
      </div>
      <footer>
        <button type="button" id="ai-accept" disabled>Accept</button>
        <button type="button" id="ai-copy" disabled>Copy</button>
        <button type="button" id="ai-retry">Retry</button>
        <button type="button" id="ai-reject">Reject</button>
      </footer>
    </div>
  `
  document.body.appendChild(root)
  const originalEl = root.querySelector('#ai-original') as HTMLElement
  const generatedEl = root.querySelector('#ai-generated') as HTMLElement
  const statusEl = root.querySelector('#ai-status') as HTMLElement
  const accept = root.querySelector('#ai-accept') as HTMLButtonElement
  const copy = root.querySelector('#ai-copy') as HTMLButtonElement
  const retry = root.querySelector('#ai-retry') as HTMLButtonElement
  const busyEl = root.querySelector('#ai-busy') as HTMLElement
  const busyLabel = root.querySelector('#ai-busy-label') as HTMLElement
  originalEl.textContent = original

  let closed = false
  let timer = 0
  const stopTimer = () => {
    window.clearInterval(timer)
    timer = 0
  }
  const close = () => {
    closed = true
    stopTimer()
    root.remove()
  }
  root.querySelector('#ai-reject')?.addEventListener('click', close)
  root.addEventListener('click', (event) => {
    if (event.target === root) close()
  })

  return {
    close,
    isClosed: () => closed,
    /** Show a spinner with the seconds waited, and block a second request. */
    setBusy(busy: boolean) {
      stopTimer()
      statusEl.textContent = ''
      accept.disabled = true
      copy.disabled = true
      retry.disabled = busy
      busyEl.hidden = !busy
      generatedEl.hidden = busy
      if (!busy) return
      const started = Date.now()
      const tick = () => {
        busyLabel.textContent = `Asking the model… ${formatElapsed(Date.now() - started)}`
      }
      tick()
      timer = window.setInterval(tick, 500)
    },
    setError(message: string) {
      generatedEl.textContent = ''
      statusEl.textContent = message
    },
    showResult(text: string, onAccept: () => void) {
      generatedEl.innerHTML = lineDiff(original, text)
      statusEl.textContent = ''
      accept.disabled = false
      copy.disabled = false
      accept.onclick = onAccept
      copy.onclick = () => void navigator.clipboard.writeText(text)
    },
    onRetry(run: () => Promise<void>) {
      retry.addEventListener('click', () => void run())
    },
  }
}

/** `65000` milliseconds becomes `1:05`. */
function formatElapsed(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function lineDiff(before: string, after: string): string {
  const a = before.split('\n')
  const b = after.split('\n')
  const width = Math.max(a.length, b.length)
  const lines: string[] = []
  for (let i = 0; i < width; i++) {
    const left = a[i]
    const right = b[i]
    const changed = left !== right
    const text = right ?? ''
    lines.push(`<span class="${changed ? 'diff-add' : ''}">${escapeHtml(text)}</span>`)
  }
  return lines.join('\n')
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch] ?? ch)
}
