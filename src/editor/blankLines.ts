import { editorViewCtx, remarkCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import type { Node as ProseNode } from '@milkdown/kit/prose/model'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

/**
 * Extra blank lines in a Markdown file are drawn as empty paragraphs. Markdown
 * ignores them, and Milkdown drops them when it parses, so without help a
 * document that has them looks shorter than the author laid it out. This
 * plugin draws those empty paragraphs as widgets. Widgets are display only: they are not part of
 * the document, and the Markdown that is saved does not change.
 *
 * The counts, measured with the book theme:
 * - `n` blank lines before the first block add `floor(n / 2)` empty paragraphs.
 * - `n` blank lines between two blocks add `floor((n - 1) / 2)`.
 */
const key = new PluginKey<DecorationSet>('maid-blank-lines')

/** Two blank lines in a row, anywhere. Documents without them skip the parse. */
const HAS_EXTRA_BLANKS = /^(?:[ \t]*\n){2}|\n[ \t]*\n[ \t]*\n/

/** The part of the Markdown syntax tree that this file reads. */
interface MarkdownTree {
  children: { position?: { start: { line: number }; end: { line: number } } }[]
}

function emptyParagraphs(count: number): HTMLElement {
  const box = document.createElement('div')
  box.className = 'maid-blanks'
  box.contentEditable = 'false'
  for (let i = 0; i < count; i += 1) {
    const paragraph = document.createElement('p')
    paragraph.appendChild(document.createElement('br'))
    box.appendChild(paragraph)
  }
  return box
}

function build(doc: ProseNode, extra: number[]): DecorationSet {
  const widgets: Decoration[] = []
  let offset = 0
  doc.forEach((child, _position, index) => {
    const count = extra[index] ?? 0
    if (count > 0) {
      widgets.push(
        Decoration.widget(offset, () => emptyParagraphs(count), {
          side: -1,
          key: `blank-${index}-${count}`,
          ignoreSelection: true,
          stopEvent: () => true,
        }),
      )
    }
    offset += child.nodeSize
  })
  return DecorationSet.create(doc, widgets)
}

export const blankLinePlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, old) {
          const extra = tr.getMeta(key) as number[] | undefined
          return extra ? build(tr.doc, extra) : old.map(tr.mapping, tr.doc)
        },
      },
      props: { decorations: (state) => key.getState(state) },
    }),
)

/**
 * The number of empty paragraphs drawn before each top-level block.
 * Returns an empty list when the Markdown has no extra blank lines.
 *
 * The tree is the one Milkdown builds the document from, so its top-level
 * nodes match the document's blocks one to one. A node that does not start a
 * source block has no line numbers and takes no blank lines.
 *
 * @param markdown The text that was loaded.
 * @param ctx Milkdown context, used for its Markdown processor.
 * @param blocks The number of top-level blocks in the loaded document.
 *   The result is empty when the tree has a different number.
 */
export function extraParagraphs(markdown: string, ctx: Ctx, blocks: number): number[] {
  if (!HAS_EXTRA_BLANKS.test(markdown)) return []
  const remark = ctx.get(remarkCtx)
  const tree = remark.runSync(remark.parse(markdown), markdown) as unknown as MarkdownTree
  if (tree.children.length !== blocks) return []

  const extra: number[] = []
  let previousEnd = 0
  let first = true
  for (const node of tree.children) {
    if (!node.position) {
      extra.push(0)
      continue
    }
    const blank = node.position.start.line - previousEnd - 1
    extra.push(first ? Math.floor(blank / 2) : Math.floor((blank - 1) / 2))
    previousEnd = node.position.end.line
    first = false
  }
  return extra
}

/** Draw the empty paragraphs for a document that was just loaded. */
export function showBlankLines(ctx: Ctx, markdown: string): void {
  const view = ctx.get(editorViewCtx)
  const extra = extraParagraphs(markdown, ctx, view.state.doc.childCount)
  view.dispatch(view.state.tr.setMeta(key, extra).setMeta('addToHistory', false))
}
