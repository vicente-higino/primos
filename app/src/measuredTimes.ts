import { useEffect, useState } from "react"
import { getTimes } from "./api"
import { loadFilter, type TimesReport } from "./times"

/** The last 28 days of measured times, loaded once for an editor. Undefined while loading or when unavailable. */
export function useMeasuredTimes(enabled = true) {
  const [report, setReport] = useState<TimesReport>()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getTimes(loadFilter, controller.signal).then(setReport).catch(() => {})
    return () => controller.abort()
  }, [enabled])
  return report
}
