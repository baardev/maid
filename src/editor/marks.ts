import { toggleMark } from '@milkdown/kit/prose/commands'
import { $command, $markSchema } from '@milkdown/kit/utils'

function inlineMark(name: string, markdownType: string, tag: string) {
  const schema = $markSchema(name, () => ({
    parseDOM: [{ tag }],
    toDOM: () => [tag, 0] as const,
    parseMarkdown: {
      match: (node: { type: string }) => node.type === markdownType,
      runner: ((state: any, node: any, markType: any) => {
        state.openMark(markType)
        state.next(node.children)
        state.closeMark(markType)
      }) as never,
    },
    toMarkdown: {
      match: (mark: { type: { name: string } }) => mark.type.name === name,
      runner: ((state: any, mark: any) => {
        state.withMark(mark, markdownType)
      }) as never,
    },
  }))

  const command = $command(`Toggle${name}`, (ctx) => () => toggleMark(schema.type(ctx)))
  return { schema, command }
}

const highlight = inlineMark('highlight', 'highlight', 'mark')
const underline = inlineMark('underline', 'underline', 'u')
const superscript = inlineMark('superscript', 'superscript', 'sup')
const subscript = inlineMark('subscript', 'subscript', 'sub')

export const highlightSchema = highlight.schema
export const toggleHighlightCommand = highlight.command
export const underlineSchema = underline.schema
export const toggleUnderlineCommand = underline.command
export const superscriptSchema = superscript.schema
export const toggleSuperscriptCommand = superscript.command
export const subscriptSchema = subscript.schema
export const toggleSubscriptCommand = subscript.command

export const markPlugins = [
  highlight.schema,
  highlight.command,
  underline.schema,
  underline.command,
  superscript.schema,
  superscript.command,
  subscript.schema,
  subscript.command,
]
