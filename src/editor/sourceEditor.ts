import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { EditorState, RangeSetBuilder, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { nextFence, scanLine } from './sourceHighlight'

/**
 * The raw Markdown editor, a CodeMirror 6 view. It holds plain text only.
 * Positions are UTF-16 offsets into that text, the same as `String.slice`.
 */
export interface SourceEditor {
  getValue(): string
  /** Replace the whole text. The undo history starts over. */
  setValue(text: string): void
  getSelection(): { from: number; to: number; text: string }
  /** Move the cursor, or select a range, and scroll it into view. */
  setSelection(from: number, to?: number): void
  replaceSelection(text: string): void
  focus(): void
}

const lineClasses = new Map<string, Decoration>()
function lineDeco(cls: string): Decoration {
  let deco = lineClasses.get(cls)
  if (!deco) {
    deco = Decoration.line({ class: cls })
    lineClasses.set(cls, deco)
  }
  return deco
}

const markDecos = new Map<string, Decoration>()
function markDeco(cls: string): Decoration {
  let deco = markDecos.get(cls)
  if (!deco) {
    deco = Decoration.mark({ class: cls })
    markDecos.set(cls, deco)
  }
  return deco
}

/** Classes for the lines CodeMirror is drawing, so a large book stays fast. */
const markdownLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = build(view)
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.decorations = build(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

function build(view: EditorView): DecorationSet {
  const doc = view.state.doc
  const builder = new RangeSetBuilder<Decoration>()
  const { from, to } = view.viewport
  const first = doc.lineAt(from).number

  let fence: string | null = null
  for (let n = 1; n < first; n += 1) fence = nextFence(doc.line(n).text, fence)

  for (let pos = doc.line(first).from; pos <= to; ) {
    const line = doc.lineAt(pos)
    const scan = scanLine(line.text, fence)
    fence = scan.fence
    if (scan.lineClass) builder.add(line.from, line.from, lineDeco(scan.lineClass))
    for (const mark of scan.marks) builder.add(line.from + mark.from, line.from + mark.to, markDeco(mark.cls))
    pos = line.to + 1
  }
  return builder.finish()
}

export function createSourceEditor(host: HTMLElement, onEdit: (text: string) => void): SourceEditor {
  let quiet = false

  const extensions: Extension[] = [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    drawSelection(),
    history(),
    EditorView.lineWrapping,
    keymap.of([...defaultKeymap, ...historyKeymap]),
    markdownLines,
    EditorView.contentAttributes.of({ spellcheck: 'false', 'aria-label': 'Markdown source' }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged && !quiet) onEdit(update.state.doc.toString())
    }),
  ]

  const view = new EditorView({ state: EditorState.create({ doc: '', extensions }), parent: host })

  return {
    getValue: () => view.state.doc.toString(),
    setValue(text) {
      quiet = true
      view.setState(EditorState.create({ doc: text, extensions }))
      quiet = false
    },
    getSelection() {
      const { from, to } = view.state.selection.main
      return { from, to, text: view.state.sliceDoc(from, to) }
    },
    setSelection(from, to = from) {
      const size = view.state.doc.length
      const anchor = Math.max(0, Math.min(size, from))
      const head = Math.max(0, Math.min(size, to))
      view.dispatch({
        selection: { anchor, head },
        effects: EditorView.scrollIntoView(head, { y: 'center' }),
      })
    },
    replaceSelection(text) {
      view.dispatch(view.state.update(view.state.replaceSelection(text), { scrollIntoView: true }))
    },
    focus: () => view.focus(),
  }
}
