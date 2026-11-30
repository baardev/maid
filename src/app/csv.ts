/**
 * A small CSV reader for the AI log. It follows RFC 4180: fields are separated
 * by commas, a field in double quotes may hold commas and line breaks, and a
 * doubled quote inside quotes is one quote.
 */

/**
 * Split CSV text into rows of fields. Blank lines are skipped, and `\n`,
 * `\r\n`, and `\r` all end a row.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  /** True once the current row has any content, so a lone `""` still counts. */
  let started = false

  const endRow = () => {
    if (started) {
      row.push(field)
      rows.push(row)
    }
    row = []
    field = ''
    started = false
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') {
        field += ch
      } else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
      }
    } else if (ch === '"' && field === '') {
      quoted = true
      started = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
      started = true
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else {
      field += ch
      started = true
    }
  }
  endRow()
  return rows
}
