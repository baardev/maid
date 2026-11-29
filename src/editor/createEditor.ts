import { Editor, rootCtx, defaultValueCtx, editorViewCtx } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'
import { math } from '@milkdown/plugin-math'
import { history } from '@milkdown/kit/plugin/history'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import type { EditorView } from '@milkdown/kit/prose/view'
import { getMarkdown, replaceAll } from '@milkdown/kit/utils'
import { extendedInlinePlugin } from './extendedInline'
import { markPlugins } from './marks'
import { attachSourceMode } from './sourceMode'
import { htmlRenderPlugins } from './htmlRender'
import { createSpellEngine } from './spellEngine'
import { createSpellPlugin, type SpellApi } from './spellcheck'
import { commentPlugins } from './comment'
import { blankLinePlugin, showBlankLines } from './blankLines'

/**
 * The editor core. Framework-agnostic: pure Milkdown/ProseMirror + DOM.
 * No Tauri, no host imports — content flows in/out via plain Markdown
 * strings, so documents stay portable plain text.
 */
export interface MaidEditor {
  editor: Editor
  getView(): EditorView
  /**
   * The document as text. Until the visual editor changes the document, this
   * is exactly the text that was loaded, so opening and saving a file leaves
   * its Markdown untouched.
   */
  getMarkdown(): string
  /** The visual editor's own Markdown for the current document, with no original text substituted. */
  serializeVisual(): string
  setMarkdown(md: string): void
  onChange(cb: (md: string) => void): void
  isSourceMode(): boolean
  toggleSourceMode(): void
  /** The selection in the source text; empty at 0 when source mode is off. */
  sourceSelection(): { from: number; to: number; text: string }
  /** Replace the selection in the source text. Does nothing when source mode is off. */
  replaceSourceSelection(text: string): void
  spell: SpellApi
}

export async function createMaidEditor(
  root: HTMLElement,
  initialDoc: string,
  onChange?: (md: string) => void,
): Promise<MaidEditor> {
  let changeCb: ((md: string) => void) | undefined = onChange
  // The visual editor rewrites Markdown when it serializes: blank lines appear
  // around HTML blocks and `&nbsp;` becomes a bare character. The text that
  // was loaded, and the serialization of it, are kept so a document that has
  // not changed reports the loaded text.
  let baselineSource = initialDoc
  let baselineSerialized: string | null = null
  const faithful = (serialized: string): string =>
    baselineSerialized !== null && serialized === baselineSerialized ? baselineSource : serialized

  let spellApi: SpellApi = {
    isEnabled: () => true,
    setEnabled() {},
    toggle: () => true,
  }
  let spellPlugins: ReturnType<typeof createSpellPlugin>['plugin'][] = []
  try {
    const engine = await createSpellEngine(['en_US', 'es_ES'])
    const spell = createSpellPlugin(engine)
    spellApi = spell.api
    spellPlugins = [spell.plugin]
  } catch (err) {
    console.error('[maid] spellcheck unavailable', err)
  }

  let builder = Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root)
      ctx.set(defaultValueCtx, initialDoc)
      const listenerManager = ctx.get(listenerCtx)
      // The listener's own Markdown is not used. It serializes the document of
      // the last transaction it counted, and it skips loads (`replaceAll`) and
      // undo, so after a load it can report the empty document that exists
      // before a file opens. Serializing the current document here reports the
      // text on screen. With no `markdownUpdated` listener, Milkdown does not
      // serialize a second time.
      listenerManager.updated(() => {
        changeCb?.(faithful(visualMarkdown()))
      })
    })
    .use(commonmark)
    .use(gfm)
    .use(commentPlugins as never)
    .use(blankLinePlugin)
    .use(htmlRenderPlugins as never)
    .use(extendedInlinePlugin)
    .use(markPlugins as never)
    .use(math) // $inline$ and $$block$$ rendered via KaTeX
    .use(history)
    .use(listener)

  for (const plugin of spellPlugins) {
    builder = builder.use(plugin as never)
  }

  const instance = await builder.create()

  function getView(): EditorView {
    return instance.action((ctx) => ctx.get(editorViewCtx))
  }

  function visualMarkdown(): string {
    return instance.action(getMarkdown())
  }

  function load(md: string) {
    instance.action(replaceAll(md))
    instance.action((ctx) => showBlankLines(ctx, md))
    baselineSource = md
    baselineSerialized = visualMarkdown()
  }
  baselineSerialized = visualMarkdown()

  const source = attachSourceMode(
    root,
    getView,
    () => faithful(visualMarkdown()),
    load,
    (md) => changeCb?.(md),
  )

  return {
    editor: instance,
    getView,
    getMarkdown: () => source.read() ?? faithful(visualMarkdown()),
    serializeVisual: visualMarkdown,
    setMarkdown(md: string) {
      load(md)
      source.write(md)
    },
    onChange(cb) {
      changeCb = cb
    },
    isSourceMode: () => source.isActive(),
    toggleSourceMode: () => source.toggle(),
    sourceSelection: () => source.selection(),
    replaceSourceSelection: (text) => source.replaceSelection(text),
    spell: spellApi,
  }
}
