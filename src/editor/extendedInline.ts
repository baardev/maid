import { $remark } from '@milkdown/kit/utils'

/**
 * Inline syntax that CommonMark leaves as plain text:
 * ==highlight==, ^sup^, ~sub~, and <u>underline</u>.
 * Strikethrough stays with GFM (`~~ ~~`), which runs before this plugin.
 */
interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
}

function phrasing(type: string, value: string): MdNode {
  return { type, children: [{ type: 'text', value }] }
}

function splitText(value: string): MdNode[] {
  const re =
    /==([^=\n]+)==|<u>([^<]+)<\/u>|<mark>([^<]+)<\/mark>|\^([^^\n]+)\^|~([^~\n]+)~|<sup>([^<]+)<\/sup>|<sub>([^<]+)<\/sub>/g
  const out: MdNode[] = []
  let last = 0
  for (const match of value.matchAll(re)) {
    const index = match.index ?? 0
    if (index > last) out.push({ type: 'text', value: value.slice(last, index) })
    const inner = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? match[6] ?? match[7] ?? ''
    const type =
      match[1] || match[3]
        ? 'highlight'
        : match[2]
          ? 'underline'
          : match[4] || match[6]
            ? 'superscript'
            : 'subscript'
    out.push(phrasing(type, inner))
    last = index + match[0].length
  }
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) })
  return out.length > 0 ? out : [{ type: 'text', value }]
}

function walk(node: MdNode) {
  if (!node.children) return
  const next: MdNode[] = []
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') next.push(...splitText(child.value))
    else {
      walk(child)
      next.push(child)
    }
  }
  node.children = next
}

function wrap(type: string, open: string, close: string) {
  return (node: MdNode, _parent: unknown, state: { containerPhrasing: (node: MdNode, info: unknown) => string }, info: unknown) =>
    open + state.containerPhrasing(node, info) + close
}

function extendedInline(this: { data: () => { toMarkdownExtensions?: unknown[] } }) {
  const data = this.data()
  const extensions = (data.toMarkdownExtensions as unknown[] | undefined) ?? []
  data.toMarkdownExtensions = extensions
  extensions.push({
    handlers: {
      highlight: wrap('highlight', '==', '=='),
      underline: wrap('underline', '<u>', '</u>'),
      superscript: wrap('superscript', '^', '^'),
      subscript: wrap('subscript', '~', '~'),
    },
  })
  return (tree: MdNode) => walk(tree)
}

export const extendedInlinePlugin = $remark('extendedInline', () => extendedInline)
