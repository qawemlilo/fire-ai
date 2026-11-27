import type { ShoppingList } from '../../shared/types'

// Sums and money formatting shared by a project's Shopping tab and the list panel.

/** An amount in the list's currency, or as a plain number while the currency is not known. */
export function money(amount: number, currency?: string): string {
  try {
    if (currency) {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
    }
  } catch {
    // Not a currency code this system knows; show the number alone.
  }
  return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** What a list is estimated to cost: the prices known so far, and how many items have none. */
export function estimate(list: ShoppingList): { total: number; priced: number; unpriced: number } {
  const priced = list.items.filter((i) => i.price !== undefined)
  return {
    total: priced.reduce((sum, i) => sum + i.price!, 0),
    priced: priced.length,
    unpriced: list.items.length - priced.length
  }
}
