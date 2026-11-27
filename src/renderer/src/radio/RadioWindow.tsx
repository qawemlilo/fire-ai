import { useEffect } from 'react'
import { applyAppearance } from '../theme'
import RadioScreen from './RadioScreen'
import { useRadio } from './store'

/** The player's own window: the same radio, in the app's colours, with nothing else around it. */
export default function RadioWindow(): React.JSX.Element {
  const init = useRadio((s) => s.init)
  const ready = useRadio((s) => s.state !== null)
  useEffect(() => {
    document.title = 'Radio'
    void window.api.settings.get().then(applyAppearance)
    void init()
  }, [init])
  if (!ready) return <div className="drag h-full" />
  return (
    <div className="grid h-full">
      <RadioScreen windowed />
    </div>
  )
}
