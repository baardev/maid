import nspell from 'nspell'

const PERSONAL_KEY = 'maid.spell.personal'
const WORD_RE = /[\p{L}][\p{L}'’-]*/gu

type SpellChecker = ReturnType<typeof nspell>

export interface SpellEngine {
  correct(word: string): boolean
  suggest(word: string): string[]
  addPersonal(word: string): void
  personalWords(): string[]
}

export async function createSpellEngine(
  languages: string[] = ['en_US', 'es_ES'],
): Promise<SpellEngine> {
  const dictionaries = await Promise.all(languages.map(loadDictionary))
  // One checker per language so each keeps its own affix rules.
  const checkers: SpellChecker[] = dictionaries.map((dict) => nspell(dict))

  const personal = loadPersonal()
  if (personal.length > 0) {
    const blob = personal.join('\n')
    for (const spell of checkers) spell.personal(blob)
  }

  return {
    correct(word: string) {
      if (!shouldCheck(word)) return true
      return checkers.some(
        (spell) => spell.correct(word) || spell.correct(word.toLowerCase()),
      )
    },
    suggest(word: string) {
      const seen = new Set<string>()
      const out: string[] = []
      for (const spell of checkers) {
        for (const suggestion of spell.suggest(word)) {
          if (seen.has(suggestion)) continue
          seen.add(suggestion)
          out.push(suggestion)
          if (out.length >= 8) return out
        }
      }
      return out
    },
    addPersonal(word: string) {
      const trimmed = word.trim()
      if (!trimmed) return
      for (const spell of checkers) spell.add(trimmed)
      const next = [...new Set([...loadPersonal(), trimmed])]
      localStorage.setItem(PERSONAL_KEY, JSON.stringify(next))
    },
    personalWords: () => loadPersonal(),
  }
}

export function eachWord(
  text: string,
  fn: (word: string, from: number, to: number) => void,
): void {
  WORD_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = WORD_RE.exec(text))) {
    fn(match[0], match.index, match.index + match[0].length)
  }
}

function shouldCheck(word: string): boolean {
  if (word.length < 2) return false
  if (/\d/.test(word)) return false
  if (word.includes('://') || word.includes('@')) return false
  // Short ALL-CAPS tokens are usually acronyms.
  if (word.length <= 5 && word === word.toUpperCase()) return false
  return true
}

async function loadDictionary(lang: string): Promise<{ aff: string; dic: string }> {
  const base = `/dicts/${lang}`
  const [aff, dic] = await Promise.all([
    fetch(`${base}.aff`).then((r) => {
      if (!r.ok) throw new Error(`dictionary missing: ${base}.aff`)
      return r.text()
    }),
    fetch(`${base}.dic`).then((r) => {
      if (!r.ok) throw new Error(`dictionary missing: ${base}.dic`)
      return r.text()
    }),
  ])
  return { aff, dic }
}

function loadPersonal(): string[] {
  try {
    const raw = localStorage.getItem(PERSONAL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((w): w is string => typeof w === 'string') : []
  } catch {
    return []
  }
}
