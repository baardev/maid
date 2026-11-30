import type { MaidEditor } from '../editor/createEditor'
import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { replaceAll } from '@milkdown/kit/utils'
import { undo } from '@milkdown/kit/prose/history'
import { generateLargeDoc } from './largeDoc'
import { parseCsv } from '../app/csv'
import { buildAiLogTable } from '../app/logViews'
import { TestBridge } from '../bridge/testBridge'

export interface TestResult {
  name: string
  ok: boolean
  detail: string
  ms?: number
}

/**
 * Verification suite for the capabilities the user asked to confirm before
 * full implementation: cursor positioning, selection, Spanish accents,
 * Unicode math symbols, LaTeX editing, and large-document performance.
 * Runs in-page against the live editor; results land in the DOM and on
 * window.__maidTestResults.
 */
export async function runVerificationSuite(maidEditor: MaidEditor): Promise<TestResult[]> {
  const results: TestResult[] = []
  const record = (r: TestResult) => {
    results.push(r)
    render(r)
  }

  // -- 1. Load large document ----------------------------------------------
  const LARGE_SECTIONS = 250 // ≈ 90k words ≈ 180+ pages
  const largeDoc = generateLargeDoc(LARGE_SECTIONS)
  let t0 = performance.now()
  maidEditor.setMarkdown(largeDoc)
  await settle(2)
  const loadMs = performance.now() - t0
  const view = maidEditor.getView()
  const domNodes = document.querySelectorAll('#write *').length
  record({
    name: 'load-large-document',
    ok: loadMs < 5000 && domNodes > 5000,
    detail: `${largeDoc.length.toLocaleString()} chars, ${domNodes.toLocaleString()} DOM nodes`,
    ms: Math.round(loadMs),
  })

  // -- 2. Typing latency mid-document ---------------------------------------
  const midPos = Math.floor(view.state.doc.content.size / 2)
  const latencies: number[] = []
  view.focus()
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(midPos))))
  await settle(1)
  for (let i = 0; i < 30; i++) {
    const tx0 = performance.now()
    const v = maidEditor.getView()
    v.dispatch(v.state.tr.insertText('x'))
    latencies.push(performance.now() - tx0)
    if (i % 10 === 0) await settle(1)
  }
  latencies.sort((a, b) => a - b)
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length
  const p95 = latencies[Math.floor(latencies.length * 0.95)]
  record({
    name: 'typing-latency-mid-doc',
    ok: avg < 16 && p95 < 50,
    detail: `avg ${avg.toFixed(2)}ms, p95 ${p95.toFixed(2)}ms, max ${latencies[latencies.length - 1].toFixed(2)}ms (frame budget 16.7ms)`,
  })

  // -- 3. Cursor positioning -------------------------------------------------
  try {
    const v = maidEditor.getView()
    const spots: Array<[string, number]> = [
      ['doc-start', 1],
      ['doc-end', v.state.doc.content.size - 1],
      ['mid-heading-area', midPos],
    ]
    let ok = true
    const detailParts: string[] = []
    for (const [label, pos] of spots) {
      const p = Math.max(0, Math.min(pos, v.state.doc.content.size))
      v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p))))
      const sel = v.state.selection
      const okHere = sel.from >= 0 && sel.to <= v.state.doc.content.size
      const coords = v.coordsAtPos(sel.from)
      ok = ok && okHere && Number.isFinite(coords.top)
      detailParts.push(`${label}: from=${sel.from} coords=(${Math.round(coords.left)},${Math.round(coords.top)})`)
    }
    record({ name: 'cursor-positioning', ok, detail: detailParts.join('; ') })
  } catch (e) {
    record({ name: 'cursor-positioning', ok: false, detail: String(e) })
  }

  // -- 4. Selection ----------------------------------------------------------
  try {
    const v = maidEditor.getView()
    const from = Math.max(0, midPos - 250)
    const to = Math.min(v.state.doc.content.size, midPos + 250)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)))
    await settle(1)
    const sel = v.state.selection
    const extracted = v.state.doc.textBetween(sel.from, sel.to, ' ')
    const spanOk = sel.to - sel.from >= 400 && extracted.length > 300
    // Verify the editor's DOM selection agrees (user-visible selection).
    const domSel = window.getSelection()
    const domOk = domSel !== null && !domSel.isCollapsed
    record({
      name: 'text-selection',
      ok: spanOk && domOk,
      detail: `range ${sel.from}–${sel.to} (${sel.to - sel.from} pos), extracted ${extracted.length} chars, DOM selection live: ${domOk}`,
    })
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(midPos))))
  } catch (e) {
    record({ name: 'text-selection', ok: false, detail: String(e) })
  }

  // -- 5. Unicode / Spanish accents round-trip -------------------------------
  const unicodeSample = [
    '## Prueba de acentuación — Español',
    '',
    'áéíóú ñ ÁÉÍÓÚ Ñ ü Ü ¿¡ Madrid año cañón esdrújula señor niño.',
    'Símbolos matemáticos Unicode: α β γ δ ε λ μ π σ φ ω ∑ ∏ ∫ ∂ ∇ ∞ ≈ ≠ ≤ ≥ ± × ÷ √ ∴ ∵ ℏ ℜ ℑ ∀ ∃ ∈ ⊂ ⊃ ∪ ∩.',
    'CJK: 中文测试 日本語 한국어. Emoji: ✍️ 📖. RTL probe: שלום مرحبا.',
  ].join('\n')
  maidEditor.setMarkdown(unicodeSample)
  await settle(2)
  const round = maidEditor.serializeVisual()
  const needed = ['áéíóú', 'cañón', 'esdrújula', '¿¡', '∑ ∏ ∫', 'ℏ', '中文测试', 'שלום']
  const missing = needed.filter((s) => !round.includes(s))
  record({
    name: 'unicode-roundtrip',
    ok: missing.length === 0,
    detail: missing.length === 0 ? 'all Spanish/math/CJK/RTL strings survived WYSIWYG→Markdown round-trip' : `LOST: ${missing.join(', ')}`,
  })

  // -- 6. LaTeX editing (inline + block math) --------------------------------
  const mathDoc = [
    '# Matemáticas',
    '',
    'Inline: $e^{i\\pi} + 1 = 0$ y $\\alpha + \\beta = \\gamma$.',
    '',
    '$$',
    '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
    '$$',
  ].join('\n')
  maidEditor.setMarkdown(mathDoc)
  await settle(3)
  const katexNodes = document.querySelectorAll('#write .katex').length
  const mathRound = maidEditor.serializeVisual()
  const mathKept = mathRound.includes('$e^{i\\pi} + 1 = 0$') && mathRound.includes('\\int_0^\\infty')
  // Editing check: modify the inline math node's source and confirm re-render.
  let editOk = false
  let editDetail = 'round-trip only'
  try {
    const v = maidEditor.getView()
    const tr = v.state.tr
    let found = false
    v.state.doc.descendants((node, pos) => {
      if (!found && node.type.name === 'math_inline') {
        found = true
        tr.replaceWith(pos, pos + node.nodeSize, node.type.create(node.attrs, v.state.schema.text('a^2 + b^2 = c^2')))
      }
      return !found
    })
    if (found) {
      v.dispatch(tr)
      await settle(2)
      const after = maidEditor.getMarkdown()
      editOk = after.includes('$a^2 + b^2 = c^2$')
      editDetail = editOk ? 'inline math node edited in place and re-rendered' : 'edit did not persist'
    }
  } catch (e) {
    editDetail = `edit failed: ${String(e)}`
  }
  record({
    name: 'latex-render-and-edit',
    ok: katexNodes >= 2 && mathKept && editOk,
    detail: `${katexNodes} .katex nodes rendered; round-trip kept syntax; ${editDetail}`,
  })

  // -- 7. Undo/redo integrity after all the above ----------------------------
  const beforeUndo = maidEditor.getMarkdown().length
  const v2 = maidEditor.getView()
  v2.dispatch(v2.state.tr.insertText('UNDO-MARK'))
  await settle(1)
  const withMark = maidEditor.getMarkdown().includes('UNDO-MARK')
  // undo via history keymap equivalent: dispatch undo command
  v2.focus()
  undo(v2.state, (tr) => v2.dispatch(tr), v2)
  await settle(1)
  const afterUndo = maidEditor.getMarkdown()
  record({
    name: 'undo-integrity',
    ok: withMark && !afterUndo.includes('UNDO-MARK') && afterUndo.length === beforeUndo,
    detail: `insert marked=${withMark}, undo removed it, doc length restored ${beforeUndo}→${afterUndo.length}`,
  })

  // -- 8. Heap snapshot (informational) --------------------------------------
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
  if (mem) {
    record({
      name: 'heap-usage',
      ok: true,
      detail: `${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB JS heap with large doc loaded`,
    })
  }

  // -- 9. CSV reader and AI log table ----------------------------------------
  const csvRows = parseCsv('a,"b, c","say ""hi""\nnext line",\r\n\r\nx,,"",y\n')
  const csvOk =
    csvRows.length === 2 &&
    csvRows[0].length === 4 &&
    csvRows[0][1] === 'b, c' &&
    csvRows[0][2] === 'say "hi"\nnext line' &&
    csvRows[0][3] === '' &&
    csvRows[1].join('|') === 'x|||y'
  const logText = (await new TestBridge().readAiLog()).text
  const logTable = buildAiLogTable(logText)
  const logRows = logTable.querySelectorAll('tbody tr')
  const firstTime = logRows[0]?.querySelector('td')?.textContent ?? ''
  const chips = [...logTable.querySelectorAll('.chip')].map((c) => c.textContent)
  // The time is shown in the local zone, so it may fall on the 29th or the 30th.
  const newestFirst = /^2026-11-(29|30) /.test(firstTime) && logRows[0]?.textContent?.includes('Translate to Spanish')
  const multiLineKept = (logRows[2]?.querySelector('.log-long')?.textContent ?? '').includes('\n\n')
  const summary = logTable.querySelector('.log-summary')?.textContent ?? ''
  record({
    name: 'csv-and-ai-log-table',
    ok:
      csvOk &&
      logRows.length === 3 &&
      newestFirst === true &&
      multiLineKept &&
      chips.join(',') === 'error,ok,ok' &&
      summary.startsWith('3 calls · 1 failed') &&
      buildAiLogTable('timestamp_utc,command\n').textContent!.includes('empty'),
    detail: `csv quoting ${csvOk ? 'ok' : 'WRONG'}; ${logRows.length} rows, newest first=${newestFirst}, chips=${chips.join('/')}; "${summary}"`,
  })

  // Restore a small doc so the app is left usable.
  maidEditor.setMarkdown('# Maid\n\nListo para editar.')
  await settle(1)

  // Expose for external tooling.
  ;(window as unknown as { __maidTestResults: TestResult[] }).__maidTestResults = results
  return results
}

function settle(frames: number): Promise<void> {
  return new Promise((resolve) => {
    let n = 0
    const tick = () => (n++ >= frames ? resolve() : requestAnimationFrame(tick))
    requestAnimationFrame(tick)
  })
}

function render(r: TestResult) {
  const el = document.getElementById('test-results')
  if (!el) return
  el.hidden = false
  const line = `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ms !== undefined ? ` (${r.ms}ms)` : ''} — ${r.detail}\n`
  el.textContent += line
}
