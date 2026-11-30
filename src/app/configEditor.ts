/**
 * The window behind **File → Edit config.yaml…**. It shows the settings file as
 * text and checks it when saved. Maid reads its settings at start-up, so a
 * saved change takes effect after a restart, which the window can do too.
 */
import type { HostBridge } from '../bridge/types'

export interface ConfigEditorOptions {
  bridge: HostBridge
  /** Full path of `config.yaml`, shown in the title bar of the window. */
  path: string
  /**
   * Restart Maid. Returns `false` when the user chose to keep working, such as
   * when they declined to discard unsaved changes in the document.
   */
  restart: () => Promise<boolean>
}

const EDITOR_ID = 'config-editor'

/** Open the editor. It resolves when the window closes. */
export async function openConfigEditor({ bridge, path, restart }: ConfigEditorOptions): Promise<void> {
  document.getElementById(EDITOR_ID)?.remove()
  const original = (await bridge.loadConfig()) ?? ''

  const root = document.createElement('div')
  root.id = EDITOR_ID
  root.innerHTML = `
    <div class="ai-panel config-panel" role="dialog" aria-modal="true" aria-labelledby="config-title">
      <header><strong id="config-title">config.yaml</strong><span id="config-path"></span></header>
      <textarea id="config-text" spellcheck="false" wrap="off"></textarea>
      <p id="config-status" role="status"></p>
      <footer>
        <span>Ctrl+S saves. Changes apply after a restart.</span>
        <button type="button" id="config-close">Close</button>
        <button type="button" id="config-save">Save</button>
        <button type="button" id="config-save-restart">Save and Restart</button>
      </footer>
    </div>
  `
  const pathEl = root.querySelector('#config-path') as HTMLElement
  pathEl.textContent = path
  pathEl.title = path
  const box = root.querySelector('#config-text') as HTMLTextAreaElement
  const status = root.querySelector('#config-status') as HTMLElement
  box.value = original
  document.body.appendChild(root)

  let saved = original
  const say = (message: string, isError = false) => {
    status.textContent = message
    status.classList.toggle('config-error', isError)
  }

  /** Save the text. Returns true when the settings were accepted and written. */
  const save = async (): Promise<boolean> => {
    try {
      await bridge.saveConfig(box.value)
      saved = box.value
      say('Saved. Restart Maid for the change to take effect.')
      return true
    } catch (err) {
      say(err instanceof Error ? err.message : String(err), true)
      return false
    }
  }

  return new Promise<void>((resolve) => {
    const close = () => {
      if (box.value !== saved && !window.confirm('Discard your changes to config.yaml?')) return
      root.remove()
      resolve()
    }

    root.querySelector('#config-save')?.addEventListener('click', () => void save())
    root.querySelector('#config-save-restart')?.addEventListener('click', async () => {
      if (!(await save())) return
      if (!(await restart())) say('Saved. Maid was not restarted.')
    })
    root.querySelector('#config-close')?.addEventListener('click', close)
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 's' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        void save()
      }
    })
    box.focus()
    box.setSelectionRange(0, 0)
  })
}
