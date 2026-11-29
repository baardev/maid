import { Plugin } from '@milkdown/kit/prose/state'
import { $nodeSchema, $prose, $remark } from '@milkdown/kit/utils'
import { unified } from 'unified'
import remarkParse from 'remark-parse'

/**
 * Render raw HTML in the document instead of showing the tags as text.
 * Block HTML that CommonMark swallows until the next blank line is split so
 * the Markdown after a closed tag (headings, lists) is parsed again.
 * Local image paths are rewritten by the desktop host when one is registered.
 */

let rewriteLocalAsset = (src: string) => src
let documentDirectory: string | null = null

export function setLocalAssetRewriter(rewrite: (src: string) => string) {
  rewriteLocalAsset = rewrite
}

/** Directory of the open file, so `images/photo.png` can be shown. */
export function setDocumentDirectory(filePath: string | null) {
  if (!filePath) {
    documentDirectory = null
    return
  }
  const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'))
  documentDirectory = slash >= 0 ? filePath.slice(0, slash) : null
}

/** Turn a document-relative or local image address into one the webview can load. */
export function resolveImageSrc(src: string): string {
  if (!src || /^(https?:|data:|blob:|asset:)/i.test(src)) return src
  let absolute = src
  if (src.startsWith('file://')) {
    absolute = decodeURIComponent(src.replace(/^file:\/\//, ''))
  } else if (!src.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(src)) {
    if (!documentDirectory) return src
    absolute = `${documentDirectory}/${src.replace(/^\.\//, '')}`
  }
  return rewriteLocalAsset(absolute)
}

export function refreshEditorImages(root: ParentNode) {
  root.querySelectorAll('img').forEach((img) => {
    const attr = img.getAttribute('src') || ''
    const raw = attr.startsWith('asset:') || attr.includes('asset.localhost') ? img.dataset.maidSrc || attr : attr
    if (!raw) return
    img.dataset.maidSrc = raw
    const next = resolveImageSrc(raw)
    if (next !== attr) img.src = next
  })
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
])

const BLOCK_TAG =
  /^<(address|article|aside|blockquote|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|main|nav|ol|p|pre|section|table|ul|li)\b/i

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  /** Source lines of the node. Only a top-level node that starts a source block keeps one. */
  position?: { start: { line: number }; end: { line: number } }
}

interface Piece {
  kind: 'html' | 'markdown'
  value: string
}

const markdownParser = unified().use(remarkParse)

function isBlockHtml(value: string): boolean {
  return BLOCK_TAG.test(value.trim())
}

function isBreak(value: string): boolean {
  return /^<br\s*\/?>$/i.test(value.trim())
}

/** Split a CommonMark HTML block into HTML elements and the Markdown between them. */
export function splitHtmlBlock(value: string): Piece[] {
  const parts: Piece[] = []
  let i = 0
  while (i < value.length) {
    while (i < value.length && /\s/.test(value[i]!)) i++
    if (i >= value.length) break
    if (value[i] !== '<') {
      const next = value.indexOf('\n<', i)
      const end = next === -1 ? value.length : next
      const text = value.slice(i, end).trim()
      if (text) parts.push({ kind: 'markdown', value: text })
      i = end
      continue
    }
    const start = i
    let depth = 0
    let sawTag = false
    while (i < value.length) {
      if (value[i] !== '<') {
        i++
        continue
      }
      const close = value.indexOf('>', i)
      if (close === -1) {
        i = value.length
        break
      }
      const tag = value.slice(i, close + 1)
      const name = /^<\/?\s*([a-zA-Z0-9]+)/.exec(tag)?.[1]?.toLowerCase() ?? ''
      const closing = /^<\s*\//.test(tag)
      const selfClosing = /\/\s*>$/.test(tag) || VOID_TAGS.has(name)
      if (!closing && !selfClosing) {
        depth++
        sawTag = true
      } else if (closing) {
        depth = Math.max(0, depth - 1)
        sawTag = true
      } else {
        sawTag = true
      }
      i = close + 1
      if (sawTag && depth === 0) break
    }
    const html = value.slice(start, i).trim()
    if (html) parts.push({ kind: 'html', value: html })
  }
  return parts
}

function parseMarkdown(text: string): MdNode[] {
  const tree = markdownParser.parse(text) as MdNode
  return tree.children ?? []
}

function htmlNodeValue(node: MdNode): string | null {
  if (node.type === 'html' && typeof node.value === 'string') return node.value
  if (
    node.type === 'paragraph' &&
    node.children?.length === 1 &&
    node.children[0]?.type === 'html' &&
    typeof node.children[0].value === 'string'
  ) {
    return node.children[0].value
  }
  return null
}

function piecesToNodes(parts: Piece[]): MdNode[] {
  const nodes: MdNode[] = []
  for (const part of parts) {
    if (part.kind === 'markdown') {
      nodes.push(...parseMarkdown(part.value))
      continue
    }
    if (isBlockHtml(part.value)) nodes.push({ type: 'htmlBlock', value: part.value })
    else nodes.push({ type: 'paragraph', children: [{ type: 'html', value: part.value }] })
  }
  return nodes
}

function expandHtml(node: MdNode): MdNode[] {
  const value = htmlNodeValue(node)
  if (value == null || isBreak(value)) return [node]
  const parts = splitHtmlBlock(value)
  if (parts.length === 1 && parts[0]?.kind === 'html' && !isBlockHtml(parts[0].value)) return [node]
  if (parts.length === 0) return [node]
  // Pieces parsed from a fragment carry line numbers relative to that
  // fragment. The first piece takes the original block's lines and the rest
  // have none, so a reader of the tree can find where each source block begins.
  return piecesToNodes(parts).map((piece, index) => ({ ...piece, position: index === 0 ? node.position : undefined }))
}

function walk(node: MdNode) {
  if (!node.children) return
  const next: MdNode[] = []
  for (const child of node.children) {
    const expanded = expandHtml(child)
    if (expanded.length === 1 && expanded[0] === child) {
      walk(child)
      next.push(child)
    } else {
      for (const piece of expanded) {
        walk(piece)
        next.push(piece)
      }
    }
  }
  node.children = next
}

function remarkHtmlBlocks(this: unknown) {
  void this
  return (tree: MdNode) => walk(tree)
}

export const htmlBlockPlugin = $remark('htmlBlocks', () => remarkHtmlBlocks)

export const htmlBlockSchema = $nodeSchema('html_block', () => ({
  group: 'block',
  atom: true,
  attrs: {
    value: { default: '', validate: 'string' },
  },
  toDOM: (node) => {
    const dom = document.createElement('div')
    dom.dataset.type = 'html-block'
    paint(dom, String(node.attrs.value ?? ''))
    return dom
  },
  parseDOM: [
    {
      tag: 'div[data-type="html-block"]',
      getAttrs: (dom) => ({ value: (dom as HTMLElement).dataset.value ?? '' }),
    },
  ],
  parseMarkdown: {
    match: (node: MdNode) => node.type === 'htmlBlock',
    runner: ((state: any, node: MdNode, type: any) => {
      state.addNode(type, { value: node.value ?? '' })
    }) as never,
  },
  toMarkdown: {
    match: (node: { type: { name: string } }) => node.type.name === 'html_block',
    runner: ((state: any, node: { attrs: { value: string } }) => {
      state.addNode('html', undefined, node.attrs.value)
    }) as never,
  },
}))

function paint(host: HTMLElement, html: string) {
  host.dataset.value = html
  host.innerHTML = html
  host.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove())
  host.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      if (attr.name.toLowerCase().startsWith('on')) el.removeAttribute(attr.name)
    }
    if (el instanceof HTMLImageElement) {
      const src = el.getAttribute('src')
      if (!src) return
      el.dataset.maidSrc = src
      const next = resolveImageSrc(src)
      if (next !== src) el.src = next
    }
  })
}

function htmlNodeView(node: { type: { name: string }; attrs: { value?: string } }) {
  const dom = document.createElement(node.type.name === 'html_block' ? 'div' : 'span')
  dom.dataset.type = node.type.name === 'html_block' ? 'html-block' : 'html'
  dom.contentEditable = 'false'
  paint(dom, String(node.attrs.value ?? ''))
  return {
    dom,
    ignoreMutation: () => true,
    update(next: { type: { name: string }; attrs: { value?: string } }) {
      if (next.type.name !== node.type.name) return false
      paint(dom, String(next.attrs.value ?? ''))
      return true
    },
  }
}

export const htmlNodeViews = $prose(
  () =>
    new Plugin({
      props: {
        nodeViews: {
          html: (node) => htmlNodeView(node),
          html_block: (node) => htmlNodeView(node),
        },
      },
    }),
)

const imageSrcPlugin = $prose(
  () =>
    new Plugin({
      view(view) {
        const paint = () => refreshEditorImages(view.dom)
        queueMicrotask(paint)
        return {
          update: paint,
        }
      },
    }),
)

export const htmlRenderPlugins = [htmlBlockPlugin, htmlBlockSchema, htmlNodeViews, imageSrcPlugin]
