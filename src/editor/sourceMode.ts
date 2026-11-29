import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { createSourceEditor } from './sourceEditor'

/**
 * Ctrl+/ switches the same document between the rendered editor and raw
 * Markdown. The shortcut is owned by the editor, not the desktop shell.
 */
export interface SourceMode {
  isActive(): boolean
  toggle(): void
  read(): string | null
  write(markdown: string): void
  /** The selection in the source text. Empty at 0 when source mode is off. */
  selection(): { from: number; to: number; text: string }
  replaceSelection(text: string): void
}

export function attachSourceMode(
  root: HTMLElement,
  getView: () => EditorView,
  getVisualMarkdown: () => string,
  setVisualMarkdown: (markdown: string) => void,
  onEdit: (markdown: string) => void,
): SourceMode {
  const host = document.createElement('div')
  host.id = 'source'
  root.insertAdjacentElement('afterend', host)

  let active = false
  let lastToggle = 0
  const source = createSourceEditor(host, (text) => {
    if (active) onEdit(text)
  })

  window.addEventListener(
    'keydown',
    (event) => {
      if (!isToggleShortcut(event)) return
      event.preventDefault()
      event.stopPropagation()
      toggle()
    },
    true,
  )

  function toggle() {
    const now = performance.now()
    if (now - lastToggle < 150) return
    lastToggle = now

    const scroller = document.getElementById('app')
    const ratio = scroller && scroller.scrollHeight > 0 ? scroller.scrollTop / scroller.scrollHeight : 0

    if (!active) {
      const markdown = getVisualMarkdown()
      const index = visualToSourceIndex(getView(), markdown)
      source.setValue(markdown)
      active = true
      document.getElementById('app')?.classList.add('source-mode')
      // CodeMirror measures its lines once it is visible, then scrolls the
      // cursor line to the middle of the window.
      source.setSelection(index)
      source.focus()
      return
    }

    const markdown = source.getValue()
    const index = source.getSelection().from
    if (markdown !== getVisualMarkdown()) setVisualMarkdown(markdown)
    active = false
    document.getElementById('app')?.classList.remove('source-mode')
    const view = getView()
    placeVisualCursor(view, markdown, index)
    view.focus()
    requestAnimationFrame(() => {
      if (scroller) scroller.scrollTop = ratio * scroller.scrollHeight
    })
  }

  return {
    isActive: () => active,
    toggle,
    read: () => (active ? source.getValue() : null),
    write(markdown: string) {
      if (active) source.setValue(markdown)
    },
    selection: () => (active ? source.getSelection() : { from: 0, to: 0, text: '' }),
    replaceSelection(text: string) {
      if (active) source.replaceSelection(text)
    },
  }
}

function isToggleShortcut(event: KeyboardEvent): boolean {
  if (!event.ctrlKey || event.altKey || event.metaKey) return false
  return event.key === '/' || event.code === 'Slash' || event.code === 'NumpadDivide'
}

function visualToSourceIndex(view: EditorView, markdown: string): number {
  const from = view.state.selection.from
  const size = Math.max(view.state.doc.content.size, 1)
  const hint = Math.round((from / size) * markdown.length)
  const $from = view.state.doc.resolve(Math.min(from, view.state.doc.content.size))
  const block = $from.parent
  if (block.isTextblock && block.textContent) {
    const at = nearestIndexOf(markdown, block.textContent, hint)
    if (at >= 0) return at + Math.min($from.parentOffset, block.textContent.length)
  }
  return Math.min(hint, markdown.length)
}

function placeVisualCursor(view: EditorView, markdown: string, index: number) {
  const lineStart = markdown.lastIndexOf('\n', Math.max(0, index - 1)) + 1
  const lineEnd = markdown.indexOf('\n', index)
  const line = markdown.slice(lineStart, lineEnd === -1 ? undefined : lineEnd)
  const plain = line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/^\s*>\s+/, '')
    .replace(/[*_`~=^]/g, '')
    .trim()
  const needle = plain.slice(0, 48)
  if (needle) {
    let found = -1
    view.state.doc.descendants((node, pos) => {
      if (found >= 0 || !node.isText || !node.text) return
      const at = node.text.indexOf(needle)
      if (at >= 0) found = pos + at
    })
    if (found >= 0) {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)).scrollIntoView())
      return
    }
  }
  const size = view.state.doc.content.size
  const pos = Math.max(0, Math.min(size, Math.round((index / Math.max(markdown.length, 1)) * size)))
  const selection = TextSelection.near(view.state.doc.resolve(pos))
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
}

function nearestIndexOf(haystack: string, needle: string, hint: number): number {
  if (!needle) return -1
  let best = -1
  let bestDist = Number.POSITIVE_INFINITY
  let from = 0
  while (from <= haystack.length) {
    const at = haystack.indexOf(needle, from)
    if (at < 0) break
    const dist = Math.abs(at - hint)
    if (dist < bestDist) {
      best = at
      bestDist = dist
    }
    from = at + 1
    if (at > hint && dist > bestDist) break
  }
  return best
}
