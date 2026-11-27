import { randomUUID } from 'crypto'
import { z } from 'zod'
import { defineTool, type ToolRecord } from '../../ai/tooldef'
import { feedChanged } from '../../feed'
import { addFeedCard } from '../../store/db'

// Social posts are kept as draft cards in the message stream for the user to copy out.
// Nothing is posted, so no approval step is needed. Direct posting is a later phase.

const PLATFORMS = { x: { name: 'X', limit: 280 }, instagram: { name: 'Instagram', limit: 2200 } }

export const socialTools: ToolRecord = {
  social_save_draft: defineTool({
    description:
      'Save a social media post as a card in the chat so the user can review and copy it. Nothing is published. X posts must be 280 characters or fewer; Instagram captions up to 2,200.',
    input: z.object({
      platform: z.enum(['x', 'instagram']),
      text: z.string().describe('The full post or caption, including any hashtags')
    }),
    label: (i) => `Saving ${PLATFORMS[i.platform].name} draft`,
    run: async (i) => {
      const { name, limit } = PLATFORMS[i.platform]
      // Count code points, the closest simple measure to how the platforms count.
      const length = [...i.text].length
      if (length > limit) {
        throw new Error(
          `This is ${length} characters; the limit is ${limit}. Shorten it and save again.`
        )
      }
      addFeedCard(`draft:${randomUUID()}`, {
        source: 'draft',
        title: `Draft post for ${name}`,
        meta: `${length} of ${limit} characters`,
        body: i.text,
        actions: [{ label: 'Copy post', kind: 'copy', value: i.text, primary: true }]
      })
      feedChanged()
      return { status: 'Saved as a draft card in the chat', length }
    },
    summary: () => 'Draft saved'
  })
}
