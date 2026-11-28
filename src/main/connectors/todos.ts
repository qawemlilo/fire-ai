import { z } from 'zod'
import { defineTool, type ToolRecord } from '../ai/tooldef'
import { todosChanged } from '../feed'
import {
  addTodo,
  addTodoList,
  listProjects,
  listTodoLists,
  listTodos,
  removeTodo,
  removeTodoList,
  renameTodoList,
  setTodoDone
} from '../store/db'
import type { Project, Todo, TodoList } from '../../shared/types'

// Tasks live inside the app, on the named To Do lists of the user's projects, so these need no
// account and no approval step.

/** A project's To Do lists with the tasks on each, as the model reads them. */
export function todoListsView(projectId: string): unknown[] {
  const tasks = listTodos()
  return listTodoLists(projectId).map((l) => ({
    list: l.name,
    tasks: tasks.filter((t) => t.listId === l.id).map(taskView)
  }))
}

const taskView = (t: Todo): unknown => ({
  id: t.id,
  title: t.title,
  origin: t.origin,
  url: t.url,
  done: Boolean(t.doneAt)
})

/** The project's list of that name, made if there is none; without a name, its first list. */
export function todoListFor(projectId: string, name?: string): TodoList | undefined {
  const wanted = name?.trim()
  if (!wanted) return listTodoLists(projectId)[0]
  return addTodoList(projectId, wanted)
}

/** The projects that have To Do lists switched on. */
const todoProjects = (): Project[] => listProjects().filter((p) => p.features.includes('todos'))

function projectNamed(name: string): Project {
  const projects = todoProjects()
  const wanted = name.trim().toLowerCase()
  const found =
    projects.find((p) => p.id === name || p.title.toLowerCase() === wanted) ??
    projects.find((p) => p.title.toLowerCase().includes(wanted))
  if (found) return found
  throw new Error(
    projects.length === 0
      ? "No project has To Do lists yet. To Do lists belong to projects that have To Do switched on: the user sets one up from the Projects card, or ticks To Do in a project's settings, first."
      : `No project with To Do lists by that name. The ones there are: ${projects.map((p) => p.title).join(', ')}.`
  )
}

export const todoListInput = z
  .string()
  .max(120)
  .optional()
  .describe(
    "Name of the To Do list to put it on; a list of that name is made if the project has none. Leave out for the project's first list."
  )

export const todoTools: ToolRecord = {
  todo_list: defineTool({
    description:
      "List the user's tasks: every project's named To Do lists with their open tasks, plus tasks checked off today. Use before completing a task to find its id, or before adding one to see which projects and lists there are.",
    input: z.object({}),
    label: () => 'Reading the To Do lists',
    run: async () => todoProjects().map((p) => ({ project: p.title, lists: todoListsView(p.id) })),
    summary: (out: { lists: { tasks: unknown[] }[] }[]) => {
      const n = out.reduce((sum, p) => sum + p.lists.reduce((s, l) => s + l.tasks.length, 0), 0)
      return `${n} task${n === 1 ? '' : 's'}`
    }
  }),

  todo_add: defineTool({
    description:
      "Add a task to a To Do list of one of the user's projects. Tasks always belong to a project; if it is not clear which one, ask. Use when the user asks to keep track of something they need to do.",
    input: z.object({
      title: z.string().min(1).max(200).describe('Short instruction starting with a verb'),
      project: z.string().min(1).describe('The title of the project the task is for'),
      list: todoListInput,
      url: z
        .string()
        .url()
        .optional()
        .describe('Link to the email, pull request, issue or page the task is about, if any')
    }),
    label: (i) => `Adding "${i.title}" to the tasks of ${i.project}`,
    run: async (i) => {
      const project = projectNamed(i.project)
      const list = todoListFor(project.id, i.list)
      const todo = addTodo({
        title: i.title,
        url: i.url && /^https?:\/\//.test(i.url) ? i.url : undefined,
        listId: list?.id,
        projectId: project.id
      })
      todosChanged()
      return { status: `Added to a To Do list of ${project.title}`, id: todo.id }
    },
    summary: () => 'Added'
  }),

  todo_complete: defineTool({
    description:
      'Check off a task by id (from todo_list), or with done set to false put a checked one back. Checked tasks leave their list the next day.',
    input: z.object({ id: z.string(), done: z.boolean().optional() }),
    label: (i) => (i.done === false ? 'Reopening a task' : 'Checking off a task'),
    run: async (i) => {
      if (!listTodos().some((t) => t.id === i.id)) throw new Error('No task with that id.')
      setTodoDone(i.id, i.done !== false)
      todosChanged()
      return { status: i.done === false ? 'Open again' : 'Checked off' }
    },
    summary: () => 'Done'
  }),

  todo_lists_edit: defineTool({
    description:
      "Make, rename or delete a To Do list of one of the user's projects. Deleting a list deletes the tasks on it, so say how many there are and be sure the user wants that.",
    input: z.object({
      project: z.string().min(1).describe('The title of the project'),
      create: z.string().max(120).optional().describe('Name of a list to make'),
      rename: z
        .object({ list: z.string(), to: z.string().min(1).max(120) })
        .optional()
        .describe('A list to rename, by its present name'),
      remove: z.string().optional().describe('Name of a list to delete, with its tasks')
    }),
    label: (i) =>
      i.create
        ? `Making the list "${i.create}" in ${i.project}`
        : i.rename
          ? `Renaming the list "${i.rename.list}"`
          : i.remove
            ? `Deleting the list "${i.remove}"`
            : `Reading the lists of ${i.project}`,
    run: async (i) => {
      const project = projectNamed(i.project)
      const named = (name: string): TodoList => {
        const lists = listTodoLists(project.id)
        const found = lists.find((l) => l.name.toLowerCase() === name.trim().toLowerCase())
        if (found) return found
        throw new Error(
          `${project.title} has no list called "${name}". Its lists: ${lists.map((l) => l.name).join(', ') || 'none'}.`
        )
      }
      if (i.create) addTodoList(project.id, i.create)
      if (i.rename) renameTodoList(named(i.rename.list).id, i.rename.to)
      if (i.remove) removeTodoList(named(i.remove).id)
      if (i.create || i.rename || i.remove) todosChanged()
      return { project: project.title, lists: listTodoLists(project.id).map((l) => l.name) }
    },
    summary: (out: { lists: string[] }) =>
      `${out.lists.length} list${out.lists.length === 1 ? '' : 's'}`
  }),

  todo_remove: defineTool({
    description:
      'Delete a task by id (from todo_list). For a task that was done, check it off instead; delete only one the user wants gone.',
    input: z.object({ id: z.string() }),
    label: () => 'Deleting a task',
    run: async (i) => {
      const task = listTodos().find((t) => t.id === i.id)
      if (!task) throw new Error('No task with that id.')
      removeTodo(i.id)
      todosChanged()
      return { status: 'Deleted', title: task.title }
    },
    summary: () => 'Deleted'
  })
}
