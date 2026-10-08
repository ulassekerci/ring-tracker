import type { RouteData } from '@ring/types'
import { useEffect, useState } from 'react'

/** Where the backend answers. `VITE_BACKEND_URL` is for a backend somewhere else, such as a local one. */
const backend =
  import.meta.env.VITE_BACKEND_URL ?? (import.meta.env.DEV ? 'http://localhost:3000' : 'https://api.ringnerede.com')

/** How long after an ask that got no answer the page asks again, in ms. */
const askAgainAfter = 3_000

/**
 * The route data, fetched once per load: `data` is undefined until it arrives. Until then `noAnswer` says
 * whether the backend has been asked and gave none. The page keeps asking until it has one.
 */
export function useRouteData(): { data?: RouteData; noAnswer: boolean } {
  const [data, setData] = useState<RouteData>()
  const [noAnswer, setNoAnswer] = useState(false)

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      try {
        const response = await fetch(`${backend}/route-data`)
        // An error page in the backend's place, such as Cloudflare's, is no answer either.
        if (!response.ok) throw new Error(`the backend answered ${response.status}`)
        const answer = (await response.json()) as RouteData
        if (stopped) return
        setData(answer)
        setNoAnswer(false)
      } catch {
        if (stopped) return
        setNoAnswer(true)
        timer = setTimeout(ask, askAgainAfter)
      }
    }
    void ask()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  return { data, noAnswer }
}
