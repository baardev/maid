import type { EditorView } from '@milkdown/kit/prose/view'
import type { MaidEditor } from '../editor/createEditor'

export interface TextCount {
  words: number
  characters: number
}

/**
 * The word rule, applied to the Markdown text, so the two editors report
 * the same number for the same file. Whitespace and ASCII punctuation (except
 * - . /) separate words, an apostrophe joins the letters after it to the word
 * before it, a punctuation-only token is dropped, and each CJK character or
 * hexagram symbol is one word. HTML tags in the text count as words.
 */
export function countWords(text: string): number {
  if (text.trim().length === 0) return 0
  let cjk = 0
  const prepared = text
    .replace(/[\u3040-\uABFF\uD7A4-\uFAFF]/gi, () => {
      cjk += 1
      return ' '
    })
    .replace(/['’]\w+/g, 'b')
    .replace(/(^|\s+)[(\u3000-\u303F)!-/:-@[-`{-~]+(\s+|$)/gm, ' ')
  const pieces = ['d', prepared, 'd'].join(' ').split(/[(\u3000-\u303F)\s!-,\\:-@[-`{-~]+/g)
  return cjk + pieces.length - 2
}

/** Characters are the length of the Markdown text, spaces included. */
export function countText(text: string): TextCount {
  return { words: countWords(text), characters: text.length }
}

/**
 * `markdown` is the document as Markdown. Source mode reads the text box, so
 * the counts follow each keystroke.
 */
export function visibleText(maidEditor: MaidEditor, markdown: string): { text: string; selected: string } {
  if (maidEditor.isSourceMode()) {
    return { text: maidEditor.getMarkdown(), selected: maidEditor.sourceSelection().text }
  }
  return { text: markdown, selected: selectionText(maidEditor.getView()) }
}

function selectionText(view: EditorView): string {
  const { from, to, empty } = view.state.selection
  if (empty) return ''
  return view.state.doc.textBetween(from, to, '\n')
}

export interface StatusBar {
  setSaved(saved: boolean): void
  setCounts(text: string, selected: string): void
  /** `level` is 1 at 100%. */
  setZoom(level: number): void
}

export function installStatusBar(): StatusBar {
  const bar = document.createElement('footer')
  bar.id = 'status-bar'
  bar.innerHTML = `
    <span id="status-save"><span id="status-dot" class="saved"></span><span id="status-save-label">Saved</span></span>
    <span id="status-words">0 words</span>
    <span id="status-chars">0 characters</span>
    <span id="status-selection" hidden></span>
    <span id="status-size"></span>
    <span id="status-zoom">100%</span>
  `
  document.body.appendChild(bar)
  const dot = bar.querySelector('#status-dot') as HTMLElement
  const label = bar.querySelector('#status-save-label') as HTMLElement
  const words = bar.querySelector('#status-words') as HTMLElement
  const chars = bar.querySelector('#status-chars') as HTMLElement
  const selection = bar.querySelector('#status-selection') as HTMLElement
  const zoom = bar.querySelector('#status-zoom') as HTMLElement
  const size = bar.querySelector('#status-size') as HTMLElement
  const showSize = () => {
    size.textContent = `${inches(window.innerWidth)} × ${inches(window.innerHeight)} in`
  }
  showSize()
  window.addEventListener('resize', showSize)

  return {
    setSaved(saved: boolean) {
      dot.className = saved ? 'saved' : 'unsaved'
      label.textContent = saved ? 'Saved' : 'Unsaved'
    },
    setCounts(text: string, selected: string) {
      const doc = countText(text)
      words.textContent = `${format(doc.words)} ${doc.words === 1 ? 'word' : 'words'}`
      chars.textContent = `${format(doc.characters)} ${doc.characters === 1 ? 'character' : 'characters'}`
      if (!selected) {
        selection.hidden = true
        selection.textContent = ''
        return
      }
      const picked = countText(selected)
      selection.hidden = false
      selection.textContent = `${format(picked.words)} ${picked.words === 1 ? 'word' : 'words'} selected, ${format(picked.characters)} ${picked.characters === 1 ? 'character' : 'characters'} selected`
    },
    setZoom(level: number) {
      zoom.textContent = `${Math.round(level * 100)}%`
    },
  }
}

function format(value: number): string {
  return value.toLocaleString('en-US')
}

/** CSS inches, the same unit as `editor.margin_left`: 96px is one inch. */
function inches(pixels: number): string {
  return (pixels / 96).toFixed(2)
}
