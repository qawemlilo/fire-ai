import type { z } from 'zod'
import type { ApprovalPreview, ChoicePrompt } from '../../shared/types'

/**
 * One capability the model can call. Connectors export a record of these.
 *
 * Tools with `approval` change something outside the app (send, create, post). The chat loop
 * shows the preview to the user and only calls `run` after they confirm.
 */
export interface ToolDef<S extends z.ZodType = z.ZodType> {
  description: string
  input: S
  /** Short text for the activity row in the chat, e.g. "Searching mail for invoices". */
  label: (input: z.infer<S>) => string
  /** May look things up first (a file's name, say); if it fails, the tool fails without asking. */
  approval?: (input: z.infer<S>) => ApprovalPreview | Promise<ApprovalPreview>
  /** For a tool that asks the user something: the options, shown as buttons on its chat row. */
  question?: (input: z.infer<S>) => ChoicePrompt
  run: (input: z.infer<S>) => Promise<unknown>
  /** One line shown in the chat when the tool finishes, e.g. "8 messages". */
  summary?: (output: never) => string
}

export function defineTool<S extends z.ZodType>(def: ToolDef<S>): ToolDef {
  return def as unknown as ToolDef
}

export type ToolRecord = Record<string, ToolDef>

/** Keeps tool output from flooding the model's context, and says so when it cuts. */
export function clip(text: string, max = 40_000): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[Cut off here: showing the first ${max} of ${text.length} characters.]`
}
