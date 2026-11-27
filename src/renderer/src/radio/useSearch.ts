import { useEffect, useState } from 'react'
import type { RadioStation } from '../../../shared/types'

/** Stations from the directory for what is typed and picked, most listened to first. */
export function useSearch(
  name: string,
  tag: string,
  country: string
): { stations: RadioStation[] | null; error: string; retry(): void } {
  const [result, setResult] = useState<{ key: string; stations?: RadioStation[]; error?: string }>({
    key: ''
  })
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([name, tag, country, attempt])
  useEffect(() => {
    let live = true
    // Typing waits for a pause before asking.
    const timer = setTimeout(() => {
      window.api.radio
        .search({ name, tag, country })
        .then((stations) => live && setResult({ key, stations }))
        .catch(
          (err: unknown) =>
            live &&
            setResult({
              key,
              // Electron prefixes the main process's message; the last sentence is ours.
              error: (err instanceof Error ? err.message : String(err)).split('Error: ').pop() ?? ''
            })
        )
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [key, name, tag, country])
  const current = result.key === key
  return {
    stations: current ? (result.stations ?? null) : null,
    error: current ? (result.error ?? '') : '',
    retry: () => setAttempt((n) => n + 1)
  }
}
