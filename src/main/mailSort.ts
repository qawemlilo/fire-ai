import { UPDATE_KINDS, type MailRule, type UpdateKind } from '../shared/types'

// Decides whether an email is a newsletter (which gets no update card while "Skip newsletters"
// is on) from its headers alone, before anything reads its text. The user's own rules come
// first; they are changed by the assistant's mail_rules tool.

export const MAX_MAIL_RULES = 100

/** The address in a From header, lower-cased: the same sender whatever name they show. */
export const senderAddress = (from: string): string =>
  (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase()

export interface MailFacts {
  from: string
  subject: string
  /** The List-Unsubscribe header, empty when the email has none. */
  listUnsubscribe: string
}

export interface MailSorting {
  newsletter: boolean
  /** Why, in words the assistant can pass on to the user. */
  why: string
  /** What a rule of the user's says the email is. */
  kind?: UpdateKind
}

/** Mailboxes that write to one customer about their own account, whatever service sends for them. */
const ACCOUNT_SENDER =
  /(^|[._+-])(billing|invoic(e|es|ing)|accounts?|payments?|receipts?|statements?|orders?|finance|security)($|[._+-])/

/** Subjects about the reader's own money, orders, bookings or account. */
const ACCOUNT_SUBJECT =
  /\b(invoices?|receipts?|statements?|payments?|refund(ed|s)?|proof of payment|debit order|amount due|overdue|past due|your (bill|order|booking|quote|subscription|account|ticket)|order (confirm\w*|number|#?\d+)|booking (confirm\w*|reference)|reservation|itinerary|e-?tickets?|boarding pass|renewal|quotation|password|verification code|verify your|security (alert|notice|code)|new (sign|log)[- ]?in|one[- ]time (pin|password|code)|otp|shipped|dispatched|out for delivery|delivered)\b/i

/** Wording of marketing, which outweighs the two above: "50% off your next invoice". */
const MARKETING_SUBJECT =
  /(\d ?% off|\b(sale|deals?|discounts?|offers?|promo(tion)?s?|black friday|cyber monday|save (up to|\d)|free|win|giveaway|newsletter|digest|webinar|roundup)\b)/i

/** Whether a rule is about this email. */
function ruleMatches(rule: MailRule, address: string, subject: string): boolean {
  if (rule.from) {
    if (rule.from.startsWith('@')) {
      const domain = address.slice(address.lastIndexOf('@') + 1)
      const wanted = rule.from.slice(1)
      if (domain !== wanted && !domain.endsWith(`.${wanted}`)) return false
    } else if (address !== rule.from) return false
  }
  if (rule.subject && !subject.toLowerCase().includes(rule.subject.toLowerCase())) return false
  return true
}

/** A rule in a few words: "billing@africaworks.co with "invoice" in the subject". */
export function describeRule(rule: MailRule): string {
  const from = rule.from ? (rule.from.startsWith('@') ? `anyone ${rule.from}` : rule.from) : ''
  const subject = rule.subject ? `"${rule.subject}" in the subject` : ''
  return from && subject ? `${from} with ${subject}` : from || `mail with ${subject}`
}

/** Sorts one email. `rules` are in the order they win: the newest first. */
export function sortMail(facts: MailFacts, rules: MailRule[]): MailSorting {
  const address = senderAddress(facts.from)
  const matching = rules.filter((r) => ruleMatches(r, address, facts.subject))
  const kind = matching.find((r) => r.kind)?.kind
  const withKind = (s: Omit<MailSorting, 'kind'>): MailSorting => (kind ? { ...s, kind } : s)

  const ruled = matching.find((r) => r.newsletter !== undefined)
  if (ruled) {
    return withKind({
      newsletter: ruled.newsletter === true,
      why: `The user's rule for ${describeRule(ruled)} says it ${ruled.newsletter ? 'is' : 'is not'} a newsletter.`
    })
  }
  // Bulk senders must offer this header; mail written by one person to another never has it.
  if (!facts.listUnsubscribe) {
    return withKind({ newsletter: false, why: 'It has no unsubscribe header.' })
  }
  // Invoices and the like are often sent through the same services as newsletters.
  if (!MARKETING_SUBJECT.test(facts.subject)) {
    if (ACCOUNT_SUBJECT.test(facts.subject)) {
      return withKind({
        newsletter: false,
        why: "It has an unsubscribe header, but its subject is about the user's own account (an invoice, receipt, order, booking or security notice)."
      })
    }
    if (ACCOUNT_SENDER.test(address.split('@')[0])) {
      return withKind({
        newsletter: false,
        why: 'It has an unsubscribe header, but it comes from a billing, accounts or security mailbox.'
      })
    }
  }
  return withKind({
    newsletter: true,
    why: 'It has an unsubscribe header, which mail sent to a list of subscribers carries.'
  })
}

/** A rule as it is saved, from what was asked for; throws when it could not sort anything. */
export function cleanMailRule(input: {
  from?: string
  subject?: string
  newsletter?: boolean
  kind?: string
}): Omit<MailRule, 'id'> {
  let from = (input.from ?? '').trim().toLowerCase()
  if (from && !from.includes('@')) from = `@${from}`
  if (from && !/^[\w.+-]*@[\w-]+(\.[\w-]+)+$/.test(from)) {
    throw new Error('The sender must be an email address, or @domain for everyone at a domain.')
  }
  const subject = (input.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!from && !subject)
    throw new Error('Say which mail the rule is for: a sender, subject words or both.')
  const kind = UPDATE_KINDS.find((k) => k === input.kind)
  if (input.newsletter === undefined && !kind) {
    throw new Error(
      'Say what the rule decides: whether the mail is a newsletter, its kind, or both.'
    )
  }
  return {
    ...(from ? { from } : {}),
    ...(subject ? { subject } : {}),
    ...(input.newsletter !== undefined ? { newsletter: input.newsletter } : {}),
    ...(kind ? { kind } : {})
  }
}
