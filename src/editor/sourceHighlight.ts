/**
 * Line classification for the Markdown source view. The source editor turns
 * the result into CodeMirror decorations, so this file has no DOM and no
 * CodeMirror in it.
 *
 * A heading line gets one class per level, sh-h1 through sh-h6. Code, quote,
 * and rule lines get one class for the whole line. Other lines carry marks
 * for list markers, HTML tags, and inline code.
 */

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})(?=\s|$)/
const QUOTE = /^\s{0,3}>/
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])(?=\s)/
const INLINE = /<!--[\s\S]*?-->|<\/?[A-Za-z][^<>]*>|`[^`\n]+`/g

export interface LineMark {
  from: number
  to: number
  cls: string
}

export interface LineScan {
  /** The fence that is still open after this line, or null. */
  fence: string | null
  /** A class for the whole line, or null. */
  lineClass: string | null
  /** Marks inside the line, in order, as offsets from the line start. */
  marks: LineMark[]
}

/** Track a fenced code block from line to line. */
export function nextFence(line: string, fence: string | null): string | null {
  const m = FENCE.exec(line)
  if (fence === null) return m ? m[1] : null
  return m && m[1][0] === fence[0] && m[1].length >= fence.length ? null : fence
}

export function scanLine(line: string, fence: string | null): LineScan {
  const after = nextFence(line, fence)
  if (fence !== null || after !== null) {
    return { fence: after, lineClass: 'sh-code', marks: [] }
  }
  const heading = HEADING.exec(line)
  if (heading) return { fence: null, lineClass: `sh-h${heading[1].length}`, marks: [] }
  if (QUOTE.test(line)) return { fence: null, lineClass: 'sh-quote', marks: [] }
  if (RULE.test(line)) return { fence: null, lineClass: 'sh-rule', marks: [] }

  const marks: LineMark[] = []
  const list = LIST.exec(line)
  if (list) marks.push({ from: list[1].length, to: list[0].length, cls: 'sh-list' })
  INLINE.lastIndex = list ? list[0].length : 0
  for (let m = INLINE.exec(line); m; m = INLINE.exec(line)) {
    marks.push({ from: m.index, to: m.index + m[0].length, cls: m[0].startsWith('`') ? 'sh-code' : 'sh-tag' })
  }
  return { fence: null, lineClass: null, marks }
}
