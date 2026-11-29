/**
 * Large-document generator for performance verification.
 * Produces a document that exercises the editor: headings, paragraphs with Unicode and
 * Spanish text, tables, task lists, blockquotes, and inline/block math.
 */
const WORDS = [
  'lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'elit', 'sed', 'eius',
  'tempor', 'incididunt', 'labore', 'dolore', 'magna', 'aliqua', 'enim', 'minim',
  'tholonia', 'manuscrito', 'capítulo', 'año', 'niño', 'esdrújula', 'señor', 'cañón',
  'αβγδ', '∑∑∫', '≈≠≤', '±·×÷', '∀∃∈', '∇∂ℏ',
]

function paragraph(rng: () => number, len: number): string {
  const out: string[] = []
  for (let i = 0; i < len; i++) out.push(WORDS[Math.floor(rng() * WORDS.length)])
  return out.join(' ')
}

export function generateLargeDoc(sections: number): string {
  let seed = 123456789
  const rng = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }

  const parts: string[] = []
  for (let s = 1; s <= sections; s++) {
    parts.push(`# Capítulo ${s} — Sección de verificación ${s}`)
    for (let p = 0; p < 8; p++) {
      parts.push(paragraph(rng, 90))
    }
    parts.push(`Texto con $e^{i\\pi} + 1 = 0$ en línea y ${s} más **negrita** *cursiva* ==resaltado==.`)
    if (s % 3 === 0) {
      parts.push('| Columna A | Columna B | Columna C |')
      parts.push('| --- | --- | --- |')
      for (let r = 0; r < 6; r++) {
        parts.push(`| celda ${s}-${r}-α | ${paragraph(rng, 4)} | ${paragraph(rng, 3)} |`)
      }
    }
    if (s % 4 === 0) {
      parts.push('$$\n\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n$$')
    }
    if (s % 5 === 0) {
      parts.push('> Cita en bloque con acentos: áéíóú ñ ¿Qué tal? — sí, bien.')
      parts.push('- [x] tarea completada\n- [ ] tarea pendiente')
    }
  }
  return parts.join('\n\n')
}
