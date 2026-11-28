import { useEffect, useState } from 'react'
import type { ActivityYear, Settings } from '../../../shared/types'

/** The years of the activity record, each with a tick for whether the assistant may read it. */
export default function ActivitySettings(props: {
  settings: Settings
  update: (patch: Partial<Settings>) => Promise<void>
}): React.JSX.Element {
  const [years, setYears] = useState<ActivityYear[] | null>(null)
  useEffect(() => {
    void window.api.activity.years().then(setYears, () => setYears([]))
  }, [])

  const hidden = props.settings.activityHiddenYears
  const toggle = (year: number, on: boolean): void =>
    void props.update({
      activityHiddenYears: on ? hidden.filter((y) => y !== year) : [...hidden, year]
    })

  return (
    <>
      <p className="text-[13px] leading-snug text-muted">
        The app notes when it is open, the screens you use, the stories you read and the stations
        you listen to, so the assistant can answer questions about your habits and recommend things.
        The record stays on this computer. The assistant reads the years ticked here.
      </p>
      {years?.length === 0 && <p className="text-[13px] text-muted">Nothing recorded yet.</p>}
      {years?.map((y) => (
        <label key={y.year} className="flex items-start gap-2.5 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--fire)]"
            checked={!hidden.includes(y.year)}
            onChange={(e) => toggle(y.year, e.target.checked)}
          />
          <span>
            <span className="font-medium">{y.year}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted">
              {y.entries.toLocaleString()} {y.entries === 1 ? 'entry' : 'entries'}
              {y.archived && ` · archived in activity/${y.year}.db`}
            </span>
          </span>
        </label>
      ))}
      <p className="text-xs leading-snug text-muted">
        Nothing is deleted. Entries more than 400 days old are moved out of the main database into a
        file for their year, in the activity folder of the app’s data folder.
      </p>
    </>
  )
}
