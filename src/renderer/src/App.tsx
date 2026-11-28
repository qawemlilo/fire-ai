import { useEffect } from 'react'
import Chat, { Panels } from './components/Chat'
import FilesWorkspace from './components/FilesWorkspace'
import Landing from './components/Landing'
import ProjectWorkspace from './components/ProjectWorkspace'
import ProjectsScreen from './components/ProjectsScreen'
import Settings from './components/Settings'
import Sidebar from './components/Sidebar'
import { useApp } from './store'
import { applyAppearance } from './theme'
import { reportActivity } from './activity'
import RadioBar from './radio/RadioBar'
import RadioScreen from './radio/RadioScreen'
import { radio, useRadio } from './radio/store'

export default function App(): React.JSX.Element {
  const init = useApp((s) => s.init)
  const ready = useApp((s) => s.settings !== null)
  const settingsOpen = useApp((s) => s.settingsOpen)
  const projectOpen = useApp((s) => s.projectOpen)
  const filesOpen = useApp((s) => s.filesOpen)
  const projectsOpen = useApp((s) => s.projectsOpen)

  useEffect(() => {
    void init()
  }, [init])

  // What is on screen is noted, for the assistant to learn the user's habits from.
  useEffect(() => (ready ? reportActivity() : undefined), [ready])

  // Colours and wallpaper follow the settings, from wherever they change.
  const settings = useApp((s) => s.settings)
  useEffect(() => {
    if (settings) applyAppearance(settings)
  }, [settings])

  // The landing screen comes back once the window has gone unused for a while.
  const landing = useApp((s) => s.landing)
  const showLanding = useApp((s) => s.showLanding)
  const idleMinutes = settings?.landingIdleMinutes ?? 0
  useEffect(() => {
    if (landing || settingsOpen || idleMinutes <= 0) return
    let timer: ReturnType<typeof setTimeout>
    const restart = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        // A dialog that is open (a ticket, a picture) is work in progress, and under the landing
        // screen it could not be used or closed. The wait starts again instead.
        if (document.querySelector('[aria-modal="true"]')) restart()
        else showLanding(true)
      }, idleMinutes * 60_000)
    }
    const signs = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const
    for (const sign of signs) window.addEventListener(sign, restart, { passive: true })
    restart()
    return () => {
      clearTimeout(timer)
      for (const sign of signs) window.removeEventListener(sign, restart)
    }
  }, [landing, settingsOpen, idleMinutes, showLanding])

  // The radio: taking the right column, or put away as a bar along the bottom of the window.
  const initRadio = useRadio((s) => s.init)
  const radioState = useRadio((s) => s.state)
  useEffect(() => {
    void initRadio()
    // Going anywhere else in the app puts the radio away small, still playing.
    return useApp.subscribe((s, prev) => {
      if (useRadio.getState().state?.mode !== 'full') return
      if (
        s.filesOpen !== prev.filesOpen ||
        s.projectOpen !== prev.projectOpen ||
        s.projectsOpen !== prev.projectsOpen ||
        s.tab !== prev.tab ||
        s.activeId !== prev.activeId
      ) {
        radio.setMode(useRadio.getState().state?.dock ?? 'side')
      }
    })
  }, [initRadio])

  if (!ready) return <div className="drag h-full" />

  return (
    <>
      {/* Under the landing screen the app keeps running but cannot be clicked or tabbed into. */}
      <div className="flex h-full flex-col" inert={landing}>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(280px,360px)_1fr]">
          <Sidebar />
          {/* The file manager, a project's workspace or the grid of projects takes the right column
            while it is open. */}
          {radioState?.mode === 'full' ? (
            <RadioScreen>
              <Panels />
            </RadioScreen>
          ) : filesOpen ? (
            <FilesWorkspace />
          ) : projectOpen ? (
            <ProjectWorkspace key={projectOpen} id={projectOpen} />
          ) : projectsOpen ? (
            <ProjectsScreen />
          ) : (
            <Chat />
          )}
          {settingsOpen && <Settings />}
        </div>
        {radioState?.mode === 'mini' && <RadioBar state={radioState} />}
      </div>
      {landing && <Landing />}
    </>
  )
}
