import { useEffect, useState } from 'react'
import { dateKey, formatCountdown, msUntilMidnight } from './date'

/** The current local date, updated when midnight passes. */
export function useToday(): string {
  const [today, setToday] = useState(dateKey)
  useEffect(() => {
    const id = setInterval(() => setToday((prev) => (dateKey() === prev ? prev : dateKey())), 1000)
    return () => clearInterval(id)
  }, [])
  return today
}

/** "hh:mm:ss" until the next local midnight, ticking every second. */
export function useCountdown(): string {
  const [ms, setMs] = useState(() => msUntilMidnight())
  useEffect(() => {
    const id = setInterval(() => setMs(msUntilMidnight()), 1000)
    return () => clearInterval(id)
  }, [])
  return formatCountdown(ms)
}
