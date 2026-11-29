import { callCommand, insert } from '@milkdown/kit/utils'
import { Fragment, Slice } from '@milkdown/kit/prose/model'
import { AllSelection } from '@milkdown/kit/prose/state'
import {
  createCodeBlockCommand,
  insertHrCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
  sinkListItemCommand,
  liftListItemCommand,
} from '@milkdown/preset-commonmark'
import { insertTableCommand, toggleStrikethroughCommand } from '@milkdown/preset-gfm'
import { redoCommand, undoCommand } from '@milkdown/plugin-history'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { MaidEditor } from './createEditor'
import { deleteComment, insertComment } from './comment'
import {
  toggleHighlightCommand,
  toggleSubscriptCommand,
  toggleSuperscriptCommand,
  toggleUnderlineCommand,
} from './marks'

type Cmd = { key: unknown }

function exec(maidEditor: MaidEditor, command: Cmd, payload?: unknown) {
  maidEditor.editor.action(callCommand(command.key as never, payload))
}

function replaceWithNode(view: EditorView, nodeName: string, text: string) {
  const type = view.state.schema.nodes[nodeName]
  if (!type) return
  const node = text ? type.create(null, view.state.schema.text(text)) : type.create()
  view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView())
}

function insertTaskList(view: EditorView) {
  const schema = view.state.schema
  const item = schema.nodes.list_item?.create(
    { checked: false },
    schema.nodes.paragraph?.create(),
  )
  const list = schema.nodes.bullet_list?.create(null, item)
  if (!list) return
  view.dispatch(view.state.tr.replaceSelectionWith(list).scrollIntoView())
}

/** Apply a menu action that changes the document. File and AI actions are handled outside. */
export function runEditorCommand(maidEditor: MaidEditor, id: string): void {
  const view = maidEditor.getView()
  view.focus()

  switch (id) {
    case 'edit-undo':
      exec(maidEditor, undoCommand)
      return
    case 'edit-redo':
      exec(maidEditor, redoCommand)
      return
    case 'edit-cut':
    case 'edit-copy':
    case 'edit-paste':
      return
    case 'edit-select-all':
      view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
      return
    case 'fmt-bold':
      exec(maidEditor, toggleStrongCommand)
      return
    case 'fmt-italic':
      exec(maidEditor, toggleEmphasisCommand)
      return
    case 'fmt-underline':
      exec(maidEditor, toggleUnderlineCommand)
      return
    case 'fmt-strike':
      exec(maidEditor, toggleStrikethroughCommand)
      return
    case 'fmt-highlight':
      exec(maidEditor, toggleHighlightCommand)
      return
    case 'fmt-sup':
      exec(maidEditor, toggleSuperscriptCommand)
      return
    case 'fmt-sub':
      exec(maidEditor, toggleSubscriptCommand)
      return
    case 'fmt-code':
      exec(maidEditor, toggleInlineCodeCommand)
      return
    case 'fmt-link': {
      const href = window.prompt('Link address')
      if (href) exec(maidEditor, toggleLinkCommand, { href })
      return
    }
    case 'fmt-math': {
      const selected = selectedText(view) || 'x'
      replaceWithNode(view, 'math_inline', selected)
      return
    }
    case 'para-h1':
    case 'para-h2':
    case 'para-h3':
    case 'para-h4':
    case 'para-h5':
    case 'para-h6':
      exec(maidEditor, wrapInHeadingCommand, Number(id.slice(-1)))
      return
    case 'para-p':
      exec(maidEditor, turnIntoTextCommand)
      return
    case 'para-ul':
      exec(maidEditor, wrapInBulletListCommand)
      return
    case 'para-ol':
      exec(maidEditor, wrapInOrderedListCommand)
      return
    case 'para-task':
      insertTaskList(view)
      return
    case 'para-quote':
      exec(maidEditor, wrapInBlockquoteCommand)
      return
    case 'para-comment':
      insertComment(view)
      return
    case 'para-comment-delete':
      deleteComment(view)
      return
    case 'para-code':
      exec(maidEditor, createCodeBlockCommand)
      return
    case 'para-math':
      replaceWithNode(view, 'math_block', selectedText(view) || 'E = mc^2')
      return
    case 'para-table':
      exec(maidEditor, insertTableCommand, { row: 3, col: 3 })
      return
    case 'para-hr':
      exec(maidEditor, insertHrCommand)
      return
    case 'para-indent':
      exec(maidEditor, sinkListItemCommand)
      return
    case 'para-outdent':
      exec(maidEditor, liftListItemCommand)
      return
    default:
      return
  }
}

/** Markdown image, or an HTML image tag that always carries a style attribute. */
export function imageMarkup(kind: 'markdown' | 'html', src: string): string {
  if (kind === 'markdown') return `![](${src})`
  const safe = src.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return `<img src="${safe}" alt="" style="">`
}

/** Insert a snippet, parsed as Markdown in the visual editor. */
export function insertMarkup(maidEditor: MaidEditor, markup: string): void {
  if (!markup) return
  if (maidEditor.isSourceMode()) {
    insertPlainText(maidEditor, markup)
    return
  }
  maidEditor.editor.action(insert(markup))
  maidEditor.getView().focus()
}

/** Insert plain clipboard text. Several lines become several paragraphs. */
export function insertPlainText(maidEditor: MaidEditor, text: string): void {
  if (!text) return
  if (maidEditor.isSourceMode()) {
    maidEditor.replaceSourceSelection(text)
    return
  }
  const view = maidEditor.getView()
  view.focus()
  const normalized = text.replace(/\r\n?/g, '\n')
  const tr = view.state.tr
  if (!normalized.includes('\n')) {
    tr.insertText(normalized)
  } else {
    const paragraph = view.state.schema.nodes.paragraph
    if (!paragraph) {
      tr.insertText(normalized)
    } else {
      const nodes = normalized.split('\n').map((line) => paragraph.create(null, line ? view.state.schema.text(line) : null))
      tr.replaceSelection(new Slice(Fragment.from(nodes), 1, 1))
    }
  }
  view.dispatch(tr.scrollIntoView())
}

export function editorSelectionText(maidEditor: MaidEditor): string {
  if (maidEditor.isSourceMode()) return maidEditor.sourceSelection().text
  return selectedText(maidEditor.getView())
}

export function deleteEditorSelection(maidEditor: MaidEditor): void {
  if (maidEditor.isSourceMode()) {
    if (maidEditor.sourceSelection().from === maidEditor.sourceSelection().to) return
    maidEditor.replaceSourceSelection('')
    return
  }
  const view = maidEditor.getView()
  const { from, to, empty } = view.state.selection
  if (empty) return
  view.dispatch(view.state.tr.delete(from, to).scrollIntoView())
}

export function selectedText(view: EditorView): string {
  const { from, to, empty } = view.state.selection
  if (empty) return ''
  return view.state.doc.textBetween(from, to, '\n')
}

export function selectionCoversDocument(view: EditorView): boolean {
  const { from, to, empty } = view.state.selection
  if (empty) return true
  return from <= 1 && to >= view.state.doc.content.size - 1
}
