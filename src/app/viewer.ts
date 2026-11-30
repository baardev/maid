/**
 * A read-only window over the editor, used by **File → View AI Log…** and
 * **File → View Vite Log…**. It shows what it is given and closes on Escape,
 * the Close button, or a click outside the panel.
 */

export interface ViewerOptions {
  title: string
  /** A short line at the right of the title, such as the file's path. */
  note?: string
  /** What to show. The window scrolls it. */
  body: HTMLElement
}

const VIEWER_ID = 'maid-viewer'

/** Open the window. Any window already open is replaced. */
export function openViewer({ title, note, body }: ViewerOptions): void {
  document.getElementById(VIEWER_ID)?.remove()
  const root = document.createElement('div')
  root.id = VIEWER_ID
  root.innerHTML = `
    <div class="ai-panel viewer-panel" role="dialog" aria-modal="true" aria-labelledby="viewer-title">
      <header><strong id="viewer-title"></strong><span id="viewer-note"></span></header>
      <div class="viewer-body" tabindex="0"></div>
      <footer><button type="button" id="viewer-close">Close</button></footer>
    </div>
  `
  // Text goes in as text, so a path or log line is never read as markup.
  root.querySelector('#viewer-title')!.textContent = title
  const noteEl = root.querySelector('#viewer-note') as HTMLElement
  noteEl.textContent = note ?? ''
  noteEl.title = note ?? ''
  root.querySelector('.viewer-body')!.appendChild(body)
  document.body.appendChild(root)

  const close = () => root.remove()
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  })
  root.addEventListener('click', (event) => {
    if (event.target === root) close()
  })
  root.querySelector('#viewer-close')?.addEventListener('click', close)
  ;(root.querySelector('.viewer-body') as HTMLElement).focus()
}

/** A message in place of a table or log, such as "The AI log is empty". */
export function viewerMessage(text: string): HTMLElement {
  const p = document.createElement('p')
  p.className = 'viewer-message'
  p.textContent = text
  return p
}
