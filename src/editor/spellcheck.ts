import { Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { eachWord, type SpellEngine } from './spellEngine'

const spellKey = new PluginKey<DecorationSet>('maid-spell')

const SKIP_NODES = new Set([
  'code_block',
  'fence',
  'code_fence',
  'math_inline',
  'math_block',
  'html',
  'html_block',
])

const SKIP_MARKS = new Set(['code', 'inline_code', 'code_inline'])

export interface SpellApi {
  isEnabled(): boolean
  setEnabled(on: boolean): void
  toggle(): boolean
}

export function createSpellPlugin(engine: SpellEngine): {
  plugin: ReturnType<typeof $prose>
  api: SpellApi
} {
  let enabled = true
  let viewRef: EditorView | null = null
  let debounceTimer = 0

  const api: SpellApi = {
    isEnabled: () => enabled,
    setEnabled(on: boolean) {
      enabled = on
      if (viewRef) {
        viewRef.dispatch(viewRef.state.tr.setMeta(spellKey, { enabled }))
      }
      syncSourceSpellcheck(enabled)
    },
    toggle() {
      api.setEnabled(!enabled)
      return enabled
    },
  }

  function scheduleRefresh(view: EditorView) {
    window.clearTimeout(debounceTimer)
    debounceTimer = window.setTimeout(() => {
      if (!enabled || viewRef !== view) return
      view.dispatch(view.state.tr.setMeta(spellKey, { refresh: true }))
    }, 280)
  }

  const plugin = $prose(
    () =>
      new Plugin({
        key: spellKey,
        view(view) {
          viewRef = view
          syncSourceSpellcheck(enabled)
          return {
            destroy() {
              window.clearTimeout(debounceTimer)
              if (viewRef === view) viewRef = null
              hideSpellMenu()
            },
          }
        },
        state: {
          init: (_config, state) => (enabled ? buildDecorations(state.doc, engine) : DecorationSet.empty),
          apply(tr, old, _oldState, newState) {
            const meta = tr.getMeta(spellKey) as { enabled?: boolean; refresh?: boolean } | undefined
            if (meta && typeof meta.enabled === 'boolean') {
              enabled = meta.enabled
            }
            if (!enabled) return DecorationSet.empty
            if (meta) return buildDecorations(newState.doc, engine)
            if (tr.docChanged) {
              if (viewRef) scheduleRefresh(viewRef)
              return old.map(tr.mapping, tr.doc)
            }
            return old.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state: EditorState) {
            return spellKey.getState(state)
          },
          handleDOMEvents: {
            contextmenu(view, event) {
              if (!enabled) return false
              return showSpellMenu(view, event, engine)
            },
            blur() {
              window.setTimeout(() => {
                if (!document.activeElement?.closest('#spell-menu')) hideSpellMenu()
              }, 150)
              return false
            },
          },
        },
      }),
  )

  return { plugin, api }
}

function buildDecorations(doc: EditorState['doc'], engine: SpellEngine): DecorationSet {
  const decorations: ReturnType<typeof Decoration.inline>[] = []
  doc.descendants((node, pos) => {
    if (SKIP_NODES.has(node.type.name)) return false
    if (!node.isText || !node.text) return
    if (node.marks.some((mark) => SKIP_MARKS.has(mark.type.name))) return

    eachWord(node.text, (word, from, to) => {
      if (engine.correct(word)) return
      decorations.push(
        Decoration.inline(pos + from, pos + to, {
          class: 'maid-spell-error',
          'data-spell-word': word,
        }),
      )
    })
  })
  return DecorationSet.create(doc, decorations)
}

function syncSourceSpellcheck(enabled: boolean) {
  document.querySelector('#source .cm-content')?.setAttribute('spellcheck', String(enabled))
}

function showSpellMenu(view: EditorView, event: MouseEvent, engine: SpellEngine): boolean {
  const target = event.target as HTMLElement | null
  const miss = target?.closest?.('.maid-spell-error') as HTMLElement | null
  if (!miss) {
    hideSpellMenu()
    return false
  }

  event.preventDefault()
  const word = miss.dataset.spellWord ?? miss.textContent ?? ''
  if (!word) return true

  const click = { x: event.clientX, y: event.clientY }
  const suggestions = engine.suggest(word)
  const menu = ensureSpellMenu()
  menu.innerHTML = ''

  for (const suggestion of suggestions) {
    menu.appendChild(
      button(suggestion, () => {
        replaceWordAtPoint(view, word, suggestion, click.x, click.y)
        hideSpellMenu()
      }),
    )
  }
  if (suggestions.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'spell-empty'
    empty.textContent = 'No suggestions'
    menu.appendChild(empty)
  }

  menu.appendChild(document.createElement('hr'))
  menu.appendChild(
    button(`Add “${word}” to dictionary`, () => {
      engine.addPersonal(word)
      view.dispatch(view.state.tr.setMeta(spellKey, { refresh: true }))
      hideSpellMenu()
    }),
  )
  menu.appendChild(button('Ignore', () => hideSpellMenu()))

  menu.style.left = `${click.x}px`
  menu.style.top = `${click.y}px`
  menu.hidden = false
  return true
}

function replaceWordAtPoint(
  view: EditorView,
  fromWord: string,
  replacement: string,
  clientX: number,
  clientY: number,
) {
  const pos = view.posAtCoords({ left: clientX, top: clientY })
  if (!pos) return
  const $pos = view.state.doc.resolve(pos.pos)
  const parent = $pos.parent
  if (!parent.isTextblock) return
  const start = $pos.start()
  const text = parent.textContent
  const offset = $pos.parentOffset

  let foundFrom = -1
  let foundTo = -1
  eachWord(text, (word, from, to) => {
    if (foundFrom >= 0) return
    if (word === fromWord && offset >= from && offset <= to) {
      foundFrom = start + from
      foundTo = start + to
    }
  })
  if (foundFrom < 0) {
    let bestDist = Number.POSITIVE_INFINITY
    eachWord(text, (word, from, to) => {
      if (word !== fromWord) return
      const dist = Math.abs((from + to) / 2 - offset)
      if (dist < bestDist) {
        bestDist = dist
        foundFrom = start + from
        foundTo = start + to
      }
    })
  }
  if (foundFrom < 0) return
  view.dispatch(view.state.tr.insertText(replacement, foundFrom, foundTo).scrollIntoView())
}

function ensureSpellMenu(): HTMLElement {
  let menu = document.getElementById('spell-menu')
  if (!menu) {
    menu = document.createElement('div')
    menu.id = 'spell-menu'
    menu.hidden = true
    document.body.appendChild(menu)
    document.addEventListener(
      'mousedown',
      (event) => {
        if (!menu?.contains(event.target as Node)) hideSpellMenu()
      },
      true,
    )
  }
  return menu
}

function hideSpellMenu() {
  const menu = document.getElementById('spell-menu')
  if (menu) menu.hidden = true
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = label
  el.addEventListener('click', onClick)
  return el
}
