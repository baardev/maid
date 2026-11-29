import { $nodeSchema, $remark } from '@milkdown/kit/utils'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

/**
 * A comment is a fenced block in the file:
 *
 * ```comment
 * Note in the margin of the draft.
 * ```
 *
 * The editor draws that fence as a yellow box on its own layer.
 */

interface MdNode {
  type: string
  lang?: string | null
  value?: string
  children?: MdNode[]
}

function remarkComments() {
  return (tree: MdNode) => {
    walk(tree)
  }
}

function walk(node: MdNode) {
  for (const child of node.children ?? []) {
    if (child.type === 'code' && (child.lang ?? '').toLowerCase() === 'comment') {
      child.type = 'maidComment'
    } else {
      walk(child)
    }
  }
}

export const commentRemark = $remark('maidComments', () => remarkComments)

export const commentSchema = $nodeSchema('maid_comment', () => ({
  content: 'text*',
  group: 'block',
  marks: '',
  defining: true,
  code: true,
  parseDOM: [
    {
      tag: 'aside.maid-comment',
      preserveWhitespace: 'full',
    },
  ],
  toDOM: () => ['aside', { class: 'maid-comment' }, 0] as const,
  parseMarkdown: {
    match: (node: MdNode) => node.type === 'maidComment',
    runner: ((state: any, node: MdNode, type: any) => {
      state.openNode(type)
      if (node.value) state.addText(node.value)
      state.closeNode()
    }) as never,
  },
  toMarkdown: {
    match: (node: { type: { name: string } }) => node.type.name === 'maid_comment',
    runner: ((state: any, node: { textContent: string }) => {
      state.addNode('code', undefined, node.textContent, { lang: 'comment' })
    }) as never,
  },
}))

export const commentPlugins = [commentRemark, commentSchema]

/** Keep these chords for the Comments menu. Ctrl+Alt+C is otherwise a code block. */
export function installCommentShortcuts(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key !== 'c' && key !== 'x' && key !== 'z') return
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )
}

/** Remove the comment block that contains the cursor. */
export function deleteComment(view: EditorView): void {
  const { $from } = view.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== 'maid_comment') continue
    const from = $from.before(depth)
    const to = $from.after(depth)
    let tr = view.state.tr.delete(from, to)
    const pos = Math.min(from, tr.doc.content.size)
    tr = tr.setSelection(TextSelection.near(tr.doc.resolve(pos))).scrollIntoView()
    view.dispatch(tr)
    view.focus()
    return
  }
}

export function insertComment(view: EditorView): void {
  const type = view.state.schema.nodes.maid_comment
  if (!type) return
  const { $from } = view.state.selection
  const pos = $from.depth === 0 ? $from.pos : $from.after(1)
  let tr = view.state.tr.insert(pos, type.create())
  tr = tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView()
  view.dispatch(tr)
  view.focus()
}

/** Turn comment fences into HTML so export keeps the yellow box. */
export function commentsForExport(markdown: string): string {
  if (!markdown.includes('```comment')) return markdown
  const body = markdown.replace(/```comment[^\n]*\n([\s\S]*?)```/g, (_match, text: string) => {
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    return `<aside class="maid-comment">\n\n${escaped.trim()}\n\n</aside>\n`
  })
  const style =
    '<style>aside.maid-comment{background:#fff4b8;border:1px solid #b5b5b5;border-radius:4px;padding:0.55rem 0.8rem;margin:0.85rem 0;}</style>\n\n'
  return style + body
}
