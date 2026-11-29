import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { MaidEditor } from '../editor/createEditor'

interface Hit {
  from: number
  to: number
}

export function openFindReplace(maidEditor: MaidEditor): void {
  let bar = document.getElementById('find-bar')
  if (!bar) {
    bar = document.createElement('form')
    bar.id = 'find-bar'
    bar.innerHTML = `
      <input id="find-query" type="text" placeholder="Find" autocomplete="off" />
      <input id="find-replace" type="text" placeholder="Replace" autocomplete="off" />
      <button type="submit">Next</button>
      <button type="button" id="find-replace-one">Replace</button>
      <button type="button" id="find-replace-all">Replace all</button>
      <button type="button" id="find-close">Close</button>
      <span id="find-status"></span>
    `
    document.body.appendChild(bar)
    bar.addEventListener('submit', (event) => {
      event.preventDefault()
      jump(maidEditor, 1)
    })
    bar.querySelector('#find-replace-one')?.addEventListener('click', () => replaceOne(maidEditor))
    bar.querySelector('#find-replace-all')?.addEventListener('click', () => replaceAll(maidEditor))
    bar.querySelector('#find-close')?.addEventListener('click', () => {
      bar?.remove()
      maidEditor.getView().focus()
    })
  }
  const query = bar.querySelector<HTMLInputElement>('#find-query')
  query?.focus()
  query?.select()
}

function queryValue(): string {
  return document.querySelector<HTMLInputElement>('#find-query')?.value ?? ''
}

function replacementValue(): string {
  return document.querySelector<HTMLInputElement>('#find-replace')?.value ?? ''
}

function setStatus(text: string) {
  const el = document.getElementById('find-status')
  if (el) el.textContent = text
}

function hits(view: EditorView, query: string): Hit[] {
  if (!query) return []
  const found: Hit[] = []
  view.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    let index = 0
    while (index <= node.text.length) {
      const at = node.text.indexOf(query, index)
      if (at < 0) break
      found.push({ from: pos + at, to: pos + at + query.length })
      index = at + Math.max(query.length, 1)
    }
  })
  return found
}

function jump(maidEditor: MaidEditor, direction: 1 | -1) {
  const query = queryValue()
  const view = maidEditor.getView()
  const all = hits(view, query)
  if (all.length === 0) {
    setStatus(query ? 'Not found' : '')
    return
  }
  const cursor = view.state.selection.from
  const next =
    direction > 0
      ? (all.find((hit) => hit.from > cursor) ?? all[0])
      : ([...all].reverse().find((hit) => hit.from < cursor) ?? all[all.length - 1])
  if (!next) return
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, next.from, next.to)).scrollIntoView(),
  )
  view.focus()
  setStatus(`${all.indexOf(next) + 1} of ${all.length}`)
}

function replaceOne(maidEditor: MaidEditor) {
  const view = maidEditor.getView()
  const query = queryValue()
  const current = view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, '\n')
  if (current !== query) jump(maidEditor, 1)
  const again = view.state.doc.textBetween(maidEditor.getView().state.selection.from, maidEditor.getView().state.selection.to, '\n')
  if (again !== query) return
  const { from, to } = maidEditor.getView().state.selection
  maidEditor.getView().dispatch(maidEditor.getView().state.tr.insertText(replacementValue(), from, to))
  jump(maidEditor, 1)
}

function replaceAll(maidEditor: MaidEditor) {
  const view = maidEditor.getView()
  const query = queryValue()
  const all = hits(view, query).sort((a, b) => b.from - a.from)
  if (all.length === 0) {
    setStatus(query ? 'Not found' : '')
    return
  }
  let tr = view.state.tr
  const replacement = replacementValue()
  for (const hit of all) tr = tr.insertText(replacement, hit.from, hit.to)
  view.dispatch(tr)
  setStatus(`Replaced ${all.length}`)
}
