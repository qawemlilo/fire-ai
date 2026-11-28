import { useRadio } from './radio/store'
import { useApp } from './store'

// Tells the main process what is in front of the user, whenever that changes, for the record of
// how the app is used (main/activity.ts). One short message per change of screen; nothing else.

type AppState = ReturnType<typeof useApp.getState>

/** A name for the screen showing, the topmost thing first. */
function screenOf(s: AppState): string {
  if (document.hidden) return ''
  if (s.landing) return 'landing'
  if (s.settingsOpen) return 'settings'
  if (s.article) return 'reader'
  if (s.newsHistoryOpen) return 'news-history'
  if (s.bookmarksOpen) return 'bookmarks'
  if (s.shoppingOpen) return 'shopping-list'
  if (s.todoOpen) return 'todo-list'
  if (s.reminderOpen) return 'reminder'
  if (s.eventOpen) return 'calendar-event'
  if (useRadio.getState().state?.mode === 'full') return 'radio'
  if (s.filesOpen) return `files-${s.filesTab}`
  if (s.projectOpen) return `project-${s.projectTab}`
  if (s.projectsOpen) return 'projects'
  return s.tab
}

/** Starts reporting. Returns a function that stops it. */
export function reportActivity(): () => void {
  let last: string | null = null
  const report = (): void => {
    const s = useApp.getState()
    const screen = screenOf(s)
    // A story counts as being read only while it is the thing in front of the user.
    const article = screen === 'reader' ? s.article : null
    const key = `${screen}\n${article?.url ?? ''}`
    if (key === last) return
    last = key
    void window.api.activity
      .viewing({
        screen,
        article: article
          ? { url: article.url, title: article.title, source: article.source }
          : undefined
      })
      .catch(() => {})
  }
  const stops = [useApp.subscribe(report), useRadio.subscribe(report)]
  document.addEventListener('visibilitychange', report)
  report()
  return () => {
    for (const stop of stops) stop()
    document.removeEventListener('visibilitychange', report)
  }
}
