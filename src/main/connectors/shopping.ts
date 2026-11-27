import { z } from 'zod'
import type { Project, ShoppingList } from '../../shared/types'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { shoppingChanged } from '../feed'
import {
  addShoppingItems,
  createShoppingList,
  listProjects,
  listShoppingLists,
  removeShoppingItem,
  removeShoppingList,
  setShoppingCurrency,
  setShoppingListCompleted,
  updateShoppingItem
} from '../store/db'

// Shopping lists live inside the app, each in one of the user's projects that has shopping lists, so, like the
// To Do lists, these need no account and no approval step. Every change is kept in the history.

const item = z.object({
  name: z.string().min(1).max(200).describe('The thing to buy, without the amount'),
  quantity: z
    .string()
    .max(40)
    .optional()
    .describe('How much, as the source gives it: "2", "500 g", "1 dozen"')
})

const link = (url?: string): string | undefined =>
  url && /^https?:\/\//.test(url) ? url : undefined

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`

/** The project with shopping lists of that title, or an error naming the ones there are. */
function generalProject(name: string): Project {
  const projects = listProjects().filter((p) => p.features.includes('shopping'))
  const wanted = name.trim().toLowerCase()
  const found =
    projects.find((p) => p.id === name || p.title.toLowerCase() === wanted) ??
    projects.find((p) => p.title.toLowerCase().includes(wanted))
  if (found) return found
  throw new Error(
    projects.length === 0
      ? "No project has shopping lists yet. Shopping lists belong to projects that have Shopping switched on: the user sets one up from the Projects card, or ticks Shopping in a project's settings, first."
      : `No project with shopping lists by that name. Shopping lists can go in: ${projects.map((p) => p.title).join(', ')}.`
  )
}

/**
 * A list as the model reads it, with the total of the prices known so far. With `projects`,
 * it also names the project the list is in.
 */
export function shoppingView(list: ShoppingList, projects?: Project[]): unknown {
  const priced = list.items.filter((i) => i.price !== undefined)
  return {
    id: list.id,
    name: list.name,
    ...(projects ? { project: projects.find((p) => p.id === list.projectId)?.title } : {}),
    origin: list.origin,
    // Completed lists are in the archive: finished shopping, kept for reference.
    completed: Boolean(list.completedAt),
    currency: list.currency,
    estimatedTotal: priced.length
      ? Math.round(priced.reduce((sum, i) => sum + i.price!, 0) * 100) / 100
      : undefined,
    itemsWithoutPrice: list.items.length - priced.length,
    items: list.items.map((i) => ({
      id: i.id,
      name: i.name,
      quantity: i.quantity,
      price: i.price,
      store: i.store,
      done: Boolean(i.doneAt)
    }))
  }
}

/**
 * Reading the lists and making one. In a chat that belongs to a project with shopping lists these are
 * tied to it: only its lists are read, and a new list belongs to it. In any other chat every
 * project's lists are read, and a new list names the project it goes in.
 */
export const shoppingListTools = (project?: { id: string; title: string }): ToolRecord => ({
  shopping_lists: defineTool({
    description: `Read ${project ? "this project's shopping lists" : "the user's shopping lists, each with the project it is in"}, including completed ones kept in the archive: every list with its items, their ids, quantities, price estimates and whether each is checked off. Use it to find list and item ids before changing anything.`,
    input: z.object({}),
    label: () => `Reading the shopping lists${project ? ` of ${project.title}` : ''}`,
    run: async () =>
      project
        ? listShoppingLists()
            .filter((l) => l.projectId === project.id)
            .map((l) => shoppingView(l))
        : listShoppingLists().map((l) => shoppingView(l, listProjects())),
    summary: (out: unknown[]) => count(out.length, 'list')
  }),

  shopping_create_list: defineTool({
    description: `Create a shopping list ${project ? 'in this project' : "in one of the user's projects that has shopping lists"}, shown on the project's Shopping tab, with its items.${project ? '' : ' Every list belongs to a project: name the one it is for, or if several could fit and the user is there to answer, ask.'} Use one entry per thing to buy and keep the amount in quantity. Returns the list with the id of each item, which shopping_set_prices needs.`,
    input: z.object({
      name: z.string().min(1).max(120).describe('Short name, e.g. "Weekly groceries"'),
      ...(project
        ? {}
        : {
            project: z
              .string()
              .min(1)
              .describe(
                'The title of the project the list is for; it must be one with shopping lists. A title that matches none returns the ones there are.'
              )
          }),
      items: z.array(item).max(200),
      origin: z
        .string()
        .max(120)
        .optional()
        .describe('Where the list came from, e.g. "Email · Anna Smith" or "Drive · Party plan"'),
      url: z.string().optional().describe('Link to the email or file it was made from, if known')
    }),
    label: (i) => `Creating the shopping list "${i.name}"`,
    run: async (i) => {
      const projectId =
        project?.id ?? generalProject(String((i as { project?: string }).project)).id
      const list = createShoppingList({
        name: i.name,
        items: i.items,
        origin: i.origin,
        url: link(i.url),
        projectId
      })
      shoppingChanged()
      return shoppingView(list)
    },
    summary: (out: { items: unknown[] }) => count(out.items.length, 'item')
  })
})

export const shoppingTools: ToolRecord = {
  ...shoppingListTools(),

  shopping_add_items: defineTool({
    description: 'Add items to an existing shopping list. Returns the list as it now stands.',
    input: z.object({ list_id: z.string(), items: z.array(item).min(1).max(200) }),
    label: (i) => `Adding ${count(i.items.length, 'item')} to a shopping list`,
    run: async (i) => {
      const list = addShoppingItems(i.list_id, i.items)
      shoppingChanged()
      return shoppingView(list)
    },
    summary: () => 'Added'
  }),

  shopping_set_prices: defineTool({
    description:
      'Fill in price estimates on a shopping list, after looking the prices up. Each price is the estimated cost of the whole line, that is, of the quantity asked for, not of one unit. All prices on a list are in one currency. Leave out items you found no reliable price for; never guess. Returns the list with its new estimated total.',
    input: z.object({
      list_id: z.string(),
      currency: z
        .string()
        .regex(/^[A-Za-z]{3}$/)
        .describe('ISO 4217 code of the currency the prices are in, e.g. "ZAR", "USD", "EUR"'),
      prices: z
        .array(
          z.object({
            item_id: z.string(),
            price: z.number().min(0).describe('Cost of the whole line in the given currency'),
            store: z.string().max(80).optional().describe('The shop the price is from'),
            url: z.string().optional().describe('The page the price was found on')
          })
        )
        .min(1)
        .max(200)
    }),
    label: (i) => `Filling in ${count(i.prices.length, 'price')}`,
    run: async (i) => {
      const list = listShoppingLists().find((l) => l.id === i.list_id)
      if (!list) throw new Error('No shopping list with that id.')
      const unknown = i.prices.filter((p) => !list.items.some((it) => it.id === p.item_id))
      for (const p of i.prices) {
        if (unknown.includes(p)) continue
        updateShoppingItem(p.item_id, { price: p.price, store: p.store, url: link(p.url) })
      }
      setShoppingCurrency(list.id, i.currency.toUpperCase())
      shoppingChanged()
      return {
        ...(unknown.length
          ? { notFound: unknown.map((p) => p.item_id), note: 'These ids are not on the list.' }
          : {}),
        list: shoppingView(listShoppingLists().find((l) => l.id === i.list_id)!)
      }
    },
    summary: () => 'Prices filled in'
  }),

  shopping_check_items: defineTool({
    description:
      'Check items on a shopping list off as bought, or uncheck them, by item id (from shopping_lists).',
    input: z.object({
      item_ids: z.array(z.string()).min(1).max(200),
      done: z.boolean().default(true)
    }),
    label: (i) => `${i.done ? 'Checking off' : 'Unchecking'} ${count(i.item_ids.length, 'item')}`,
    run: async (i) => {
      const changed = i.item_ids.filter((id) => updateShoppingItem(id, { done: i.done }))
      shoppingChanged()
      if (changed.length === 0) throw new Error('No items with those ids.')
      return { status: i.done ? 'Checked off' : 'Unchecked', items: changed.length }
    },
    summary: () => 'Done'
  }),

  shopping_complete_list: defineTool({
    description:
      "Mark a shopping list as completed, which moves it to the archive on its project's Shopping tab, or bring an archived list back into use. Use when the user says the shopping is done.",
    input: z.object({ list_id: z.string(), completed: z.boolean().default(true) }),
    label: (i) => (i.completed ? 'Archiving a shopping list' : 'Reopening a shopping list'),
    run: async (i) => {
      if (!setShoppingListCompleted(i.list_id, i.completed)) {
        throw new Error('No shopping list with that id.')
      }
      shoppingChanged()
      return { status: i.completed ? 'Completed and moved to the archive' : 'Back in use' }
    },
    summary: () => 'Done'
  }),

  shopping_remove: defineTool({
    description:
      'Remove items from a shopping list by item id, or remove a whole list by list id. Only when the user asks for it.',
    input: z.object({
      item_ids: z.array(z.string()).max(200).default([]),
      list_id: z.string().optional().describe('Set to remove the whole list and everything on it')
    }),
    label: (i) =>
      i.list_id ? 'Removing a shopping list' : `Removing ${count(i.item_ids.length, 'item')}`,
    run: async (i) => {
      const removed = i.item_ids.filter((id) => removeShoppingItem(id)).length
      const list = i.list_id && listShoppingLists().some((l) => l.id === i.list_id)
      if (i.list_id && list) removeShoppingList(i.list_id)
      shoppingChanged()
      if (removed === 0 && !list) throw new Error('Nothing with those ids.')
      return { itemsRemoved: removed, listRemoved: Boolean(list) }
    },
    summary: () => 'Removed'
  })
}
