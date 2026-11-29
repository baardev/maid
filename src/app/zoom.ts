const MIN = 0.5
const MAX = 3
const STEP = 0.1

let level = 1
let lastStep = 0
const listeners = new Set<(level: number) => void>()

/** Current document zoom, where 1 is 100%. */
export function zoomLevel(): number {
  return level
}

/** Calls `listener` now and again whenever the zoom changes. */
export function onZoom(listener: (level: number) => void): () => void {
  listeners.add(listener)
  listener(level)
  return () => listeners.delete(listener)
}

/** Enlarge or shrink the document. `direction` is 1 to zoom in, -1 to zoom out. */
export function zoomBy(direction: 1 | -1) {
  const now = performance.now()
  // A menu accelerator and the key listener can both see one keypress.
  if (now - lastStep < 30) return
  lastStep = now
  level = Math.round(Math.min(MAX, Math.max(MIN, level + direction * STEP)) * 100) / 100
  const app = document.getElementById('app')
  if (app) app.style.zoom = String(level)
  // Source mode scales its text size from this value. CodeMirror reads
  // positions from the page, and CSS zoom shifts clicks away from the text.
  document.documentElement.style.setProperty('--maid-zoom', String(level))
  for (const listener of listeners) listener(level)
}

export function installZoomShortcuts() {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.ctrlKey || !event.altKey || event.metaKey) return
      if (isZoomIn(event)) {
        event.preventDefault()
        event.stopPropagation()
        zoomBy(1)
      } else if (isZoomOut(event)) {
        event.preventDefault()
        event.stopPropagation()
        zoomBy(-1)
      }
    },
    true,
  )
}

function isZoomIn(event: KeyboardEvent): boolean {
  return event.key === '+' || event.key === '=' || event.code === 'Equal' || event.code === 'NumpadAdd'
}

function isZoomOut(event: KeyboardEvent): boolean {
  return event.key === '-' || event.code === 'Minus' || event.code === 'NumpadSubtract'
}
