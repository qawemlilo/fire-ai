import { z } from 'zod'
import { defineTool, type ToolRecord } from '../ai/tooldef'

// Lets the assistant put a choice to the user as buttons instead of a typed question. The tool
// itself only shows the options: the pick comes back as the user's next message, so they are
// just as free to type something else.

export const askTools: ToolRecord = {
  ask_user: defineTool({
    description:
      'Ask the user to choose between a few concrete options, shown as buttons in the chat. Use it whenever you need a decision that has a short list of sensible answers: which of several matches or events they mean, how long before something to be reminded, which ways to be notified. Their answer arrives as their next message, so after calling this, end your turn without writing anything more and without calling other tools. Ask one question at a time, and never one the user has already answered. Put the facts that tell options apart (date, place, price) in each option, not in a message before it.',
    input: z.object({
      question: z.string().min(1).max(300).describe('The question, as one short sentence'),
      options: z
        .array(
          z.object({
            label: z
              .string()
              .min(1)
              .max(80)
              .describe('The answer as the user would say it, e.g. "3 days before"'),
            detail: z
              .string()
              .max(160)
              .optional()
              .describe('What tells it apart: e.g. the date and venue, or the date it works out to')
          })
        )
        .min(2)
        .max(8),
      multiple: z.boolean().optional().describe('True when the user may pick more than one option')
    }),
    label: (i) => i.question,
    question: (i) => ({
      text: i.question,
      options: i.options.map((o) => ({
        label: o.label,
        ...(o.detail ? { detail: o.detail } : {})
      })),
      ...(i.multiple ? { multiple: true } : {})
    }),
    run: async () => ({
      status:
        'The options are on screen. End your turn now; the answer will be the next message from the user.'
    })
  })
}
