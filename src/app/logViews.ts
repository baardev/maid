/**
 * The windows behind **File → View AI Log…** and **File → View Vite Log…**.
 * The AI log is a CSV file, which is shown as a table. The Vite log is plain
 * text, which is shown as it is, scrolled to the newest line.
 */
import type { LogFile } from '../bridge/types'
import { parseCsv } from './csv'
import { openViewer, viewerMessage } from './viewer'

/** Columns shown with a friendly heading. Any other column keeps its own name. */
const HEADINGS: Record<string, string> = {
  timestamp_utc: 'Time',
  command: 'Command',
  model: 'Model',
  query: 'Query',
  status: 'Status',
  error: 'Error',
  input_chars: 'Input chars',
  prompt_tokens: 'Prompt tokens',
  completion_tokens: 'Reply tokens',
  cost_usd: 'Cost',
}

/** Columns that hold numbers, which are aligned to the right. */
const NUMERIC = new Set(['input_chars', 'prompt_tokens', 'completion_tokens', 'cost_usd'])

/** Columns that can hold long or multi-line text, which is cut short until clicked. */
const LONG_TEXT = new Set(['query', 'error'])

/** Show the AI log as a table. */
export function showAiLog(file: LogFile): void {
  openViewer({ title: 'AI Log', note: file.path, body: buildAiLogTable(file.text) })
}

/** Show the end of the Vite log. */
export function showViteLog(file: LogFile): void {
  let body: HTMLElement
  if (file.text.trim() === '') {
    body = viewerMessage('The Vite log is empty. Maid writes it only when it is started with ./maid.sh --dev.')
  } else {
    body = document.createElement('pre')
    body.className = 'viewer-log'
    body.textContent = file.text
  }
  openViewer({ title: 'Vite Log', note: file.path, body })
  // Newest lines are at the bottom, so start there.
  const scroller = document.querySelector('#maid-viewer .viewer-body')
  if (scroller) scroller.scrollTop = scroller.scrollHeight
}

/**
 * Turn the AI log's CSV text into a table, newest call first, with a one-line
 * summary above it. An empty log gives a message in place of the table.
 */
export function buildAiLogTable(csv: string): HTMLElement {
  const rows = parseCsv(csv)
  if (rows.length < 2) return viewerMessage('The AI log is empty. Each AI command adds a line to it.')

  const [header, ...records] = rows
  const column = (name: string) => header.indexOf(name)
  const wrap = document.createElement('div')

  const summary = document.createElement('p')
  summary.className = 'log-summary'
  const failed = records.filter((r) => r[column('status')] === 'error').length
  const cost = records.reduce((sum, r) => sum + (Number(r[column('cost_usd')]) || 0), 0)
  const parts = [`${records.length} ${records.length === 1 ? 'call' : 'calls'}`]
  if (failed > 0) parts.push(`${failed} failed`)
  if (column('cost_usd') >= 0) parts.push(`total cost ${formatCost(cost)}`)
  parts.push('newest first, click a row to show all of its text')
  summary.textContent = parts.join(' · ')
  wrap.appendChild(summary)

  const table = document.createElement('table')
  table.className = 'log-table'
  const head = table.createTHead().insertRow()
  for (const name of header) {
    const th = document.createElement('th')
    th.textContent = HEADINGS[name] ?? name
    if (NUMERIC.has(name)) th.className = 'num'
    head.appendChild(th)
  }

  const bodyEl = table.createTBody()
  for (const record of [...records].reverse()) {
    const tr = bodyEl.insertRow()
    tr.addEventListener('click', () => tr.classList.toggle('expanded'))
    header.forEach((name, i) => tr.appendChild(buildCell(name, record[i] ?? '')))
  }
  wrap.appendChild(table)
  return wrap
}

function buildCell(name: string, value: string): HTMLTableCellElement {
  const td = document.createElement('td')
  if (value === '') {
    td.className = NUMERIC.has(name) ? 'num muted' : 'muted'
    td.textContent = '–'
    return td
  }
  if (name === 'timestamp_utc') {
    td.textContent = formatTime(value)
    td.title = `${value} (UTC)`
    td.className = 'nowrap'
  } else if (name === 'status') {
    const chip = document.createElement('span')
    chip.className = value === 'ok' ? 'chip chip-ok' : 'chip chip-error'
    chip.textContent = value
    td.appendChild(chip)
  } else if (NUMERIC.has(name)) {
    td.className = 'num'
    td.textContent = name === 'cost_usd' ? formatCost(Number(value)) : formatCount(value)
  } else if (LONG_TEXT.has(name)) {
    const text = document.createElement('div')
    text.className = 'log-long'
    text.textContent = value
    td.appendChild(text)
  } else {
    td.textContent = value
  }
  return td
}

/** The time in the reader's own time zone, such as `2026-11-29 14:51`. */
function formatTime(utc: string): string {
  const date = new Date(utc)
  if (Number.isNaN(date.getTime())) return utc
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatCount(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString() : value
}

function formatCost(value: number): string {
  return Number.isFinite(value) ? `$${value.toFixed(4)}` : '–'
}
