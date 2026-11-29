import 'katex/dist/katex.min.css'
import './styles/base.css'
import './styles/setup-style.css'

import { createMaidEditor, type MaidEditor } from './editor/createEditor'
import { setLocalAssetRewriter } from './editor/htmlRender'
import { selectBridge } from './bridge'
import { startSession } from './app/controller'
import { installZoomShortcuts } from './app/zoom'
import { installCommentShortcuts } from './editor/comment'
import { runVerificationSuite } from './test/harness'

declare global {
  interface Window {
    __maid?: {
      editor: MaidEditor
      getMarkdown(): string
    }
  }
}

async function boot(): Promise<void> {
  const bridge = await selectBridge()
  console.info(`[maid] host bridge: ${bridge.id}`)
  if (bridge.id === 'tauri') {
    const { convertFileSrc } = await import('@tauri-apps/api/core')
    setLocalAssetRewriter((src) => convertFileSrc(src))
  }

  installZoomShortcuts()
  installCommentShortcuts()

  const root = document.getElementById('write')
  if (!root) throw new Error('#write root missing')

  const maidEditor = await createMaidEditor(root, '')
  await startSession(bridge, maidEditor)

  window.__maid = {
    editor: maidEditor,
    getMarkdown: () => maidEditor.getMarkdown(),
  }

  const params = new URLSearchParams(location.search)
  if (params.get('test') === '1') {
    // Yield one frame so the editor paints before heavy work starts.
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    try {
      await runVerificationSuite(maidEditor)
    } catch (e) {
      const el = document.getElementById('test-results')
      if (el) {
        el.hidden = false
        el.textContent += `SUITE ERROR: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`
      }
      console.error('[maid] verification suite failed:', e)
    }
  }
}

window.addEventListener('error', (ev) => {
  const el = document.getElementById('test-results')
  if (el && !el.hidden) el.textContent += `PAGE ERROR: ${ev.message}\n`
})
window.addEventListener('unhandledrejection', (ev) => {
  const el = document.getElementById('test-results')
  if (el && !el.hidden) el.textContent += `UNHANDLED REJECTION: ${String(ev.reason)}\n`
})

void boot()
