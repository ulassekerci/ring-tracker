import type { LiveResponse } from '@ring/types'
import { DateTime } from 'luxon'
import { useEffect, useState } from 'react'
import { backend } from './backend.ts'

/**
 * How often the page asks for the live response, in ms. An ask with no answer after as long is abandoned, so
 * that asks can't pile up.
 */
const askEvery = 3_000

/** How old the newest answer is, in ms, when what the page shows of it turns grey. */
const staleAfter = 10_000

/** How old the newest answer is, in ms, when what the page shows of it is removed. */
const goneAfter = 60_000

/** What the page holds of the live response. */
export interface Live {
  /** What the newest answer holds, until it is too old to show. */
  response?: LiveResponse
  /** Whether the newest answer is old enough that what the page shows of it is grey. */
  stale: boolean
  /** Whether to tell the rider that the backend doesn't answer. */
  noConnection: boolean
  /** The backend's time in the newest answer, if there has been one. */
  updated?: DateTime
  /**
   * How far the backend's clock is ahead of the phone's, in ms, if there has been an answer. What moves between
   * answers reads the backend's time as the phone's clock and this.
   */
  ahead?: number
}

/** The newest answer. */
interface Held {
  response: LiveResponse
  /** The backend's time in it. */
  time: DateTime
  /** What the phone's clock read when it arrived. */
  arrivedAt: number
  /** How far the backend's clock is ahead of the phone's, in ms. */
  ahead: number
}

/**
 * The live response, as the page holds it. The page asks for it again and again while it is visible, through
 * failures too.
 */
export function useLive(): Live {
  const [held, setHeld] = useState<Held>()
  // The phone's clock is never read for the time, which only the backend knows. Two readings of it say how
  // long ago an answer arrived, and that holds through a locked phone, where a timer stands still.
  const [clock, setClock] = useState(() => Date.now())
  /** What the phone's clock read when the page last came to be visible. Undefined while it is hidden. */
  const [visibleSince, setVisibleSince] = useState<number>()

  useEffect(() => {
    /** The ask that is waiting for its answer, if one is. */
    let waiting: AbortController | undefined
    const ask = async () => {
      const abandon = (waiting = new AbortController())
      const tooLate = setTimeout(() => abandon.abort(), askEvery)
      try {
        const answer = await fetch(`${backend}/live`, { signal: abandon.signal })
        const unchanged = answer.status === 304
        // "Not ready" is no answer, and so is an error page in the backend's place, such as Cloudflare's.
        if (!answer.ok && !unchanged) throw new Error(`the backend answered ${answer.status}`)
        const time = DateTime.fromHTTP(answer.headers.get('Date') ?? '')
        if (!time.isValid) throw new Error('the answer has no time')
        // An unchanged answer has no body, and the page keeps what it holds.
        const response = unchanged ? undefined : ((await answer.json()) as LiveResponse)
        const arrivedAt = Date.now()
        setHeld((held) => {
          const newest = response ?? held?.response
          // `Date` is to the whole second, so an answer says how far ahead the backend's clock is to within
          // one. What the page read before stays while this answer agrees with it: what moves by it would
          // otherwise be thrown up to a second back or on at every answer.
          const least = time.toMillis() - arrivedAt
          const ahead = Math.min(Math.max(held?.ahead ?? least, least), least + 999)
          return newest && { response: newest, time, arrivedAt, ahead }
        })
        setClock(arrivedAt)
      } catch {
        // No answer. The page keeps what it holds.
      } finally {
        clearTimeout(tooLate)
      }
    }

    let timer: ReturnType<typeof setInterval> | undefined
    const stop = () => {
      clearInterval(timer)
      waiting?.abort()
    }
    /** Asks at once and then by the clock while the page is visible, and stops while it is hidden. */
    const seen = () => {
      stop()
      const visible = document.visibilityState === 'visible'
      const now = Date.now()
      setClock(now)
      setVisibleSince(visible ? now : undefined)
      if (!visible) return
      void ask()
      timer = setInterval(() => void ask(), askEvery)
    }
    seen()
    document.addEventListener('visibilitychange', seen)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])

  const arrivedAt = held?.arrivedAt
  /**
   * Since when the page has been visible with no answer. Time while it was hidden doesn't count, so a page
   * that comes back and gets an answer never says that it got none.
   */
  const unansweredSince = visibleSince === undefined ? undefined : Math.max(visibleSince, arrivedAt ?? visibleSince)
  useEffect(() => {
    // The clock is read again at the next time when the page has something else to show.
    const due = [
      ...(arrivedAt === undefined ? [] : [arrivedAt + staleAfter, arrivedAt + goneAfter]),
      ...(unansweredSince === undefined ? [] : [unansweredSince + staleAfter]),
    ].filter((time) => time > clock)
    if (due.length === 0) return
    const timer = setTimeout(() => setClock(Date.now()), Math.min(...due) - Date.now())
    return () => clearTimeout(timer)
  }, [arrivedAt, unansweredSince, clock])

  const age = arrivedAt === undefined ? Infinity : clock - arrivedAt
  return {
    response: age < goneAfter ? held?.response : undefined,
    stale: age >= staleAfter,
    noConnection: unansweredSince !== undefined && clock - unansweredSince >= staleAfter,
    updated: held?.time,
    ahead: held?.ahead,
  }
}
