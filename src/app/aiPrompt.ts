/**
 * The window behind **AI → Custom…**. It asks for a prompt and hands the text
 * to the same review flow as the configured AI commands.
 */

/** Added after the typed prompt, so the reply replaces the selection cleanly. */
export const CUSTOM_PROMPT_SUFFIX = 'Return only the resulting text, with no preamble or commentary.'

/** The last prompt typed in this session. It fills the box the next time. */
let lastPrompt = ''

/**
 * Open the prompt window and wait for the user.
 *
 * Enter inserts a new line. Ctrl+Enter or the Run button submits, and Escape,
 * Cancel, or a click outside the panel closes the window.
 *
 * @returns The prompt text, or `null` when the user cancels or submits an empty box.
 */
export function askForPrompt(): Promise<string | null> {
  document.getElementById('ai-prompt')?.remove()
  const root = document.createElement('div')
  root.id = 'ai-prompt'
  root.innerHTML = `
    <div class="ai-panel ai-prompt-panel" role="dialog" aria-modal="true" aria-labelledby="ai-prompt-title">
      <header><strong id="ai-prompt-title">Custom AI prompt</strong></header>
      <p>The selected text, or the whole document when nothing is selected, is sent with this prompt.</p>
      <textarea id="ai-prompt-text" rows="6" spellcheck="true" placeholder="For example: Rewrite this as a numbered list"></textarea>
      <footer>
        <span>Ctrl+Enter runs</span>
        <button type="button" id="ai-prompt-cancel">Cancel</button>
        <button type="button" id="ai-prompt-run" disabled>Run</button>
      </footer>
    </div>
  `
  document.body.appendChild(root)
  const box = root.querySelector('#ai-prompt-text') as HTMLTextAreaElement
  const run = root.querySelector('#ai-prompt-run') as HTMLButtonElement
  box.value = lastPrompt
  run.disabled = box.value.trim() === ''

  return new Promise((resolve) => {
    const finish = (value: string | null) => {
      root.remove()
      resolve(value)
    }
    const submit = () => {
      const text = box.value.trim()
      if (!text) return
      lastPrompt = text
      finish(text)
    }

    box.addEventListener('input', () => {
      run.disabled = box.value.trim() === ''
    })
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        submit()
      }
    })
    root.addEventListener('click', (event) => {
      if (event.target === root) finish(null)
    })
    run.addEventListener('click', submit)
    root.querySelector('#ai-prompt-cancel')?.addEventListener('click', () => finish(null))
    box.focus()
    box.select()
  })
}
