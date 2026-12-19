import { useEffect, useState } from "react"
import { getTimes } from "./api"
import type { TimesFilter, TimesReport } from "./times"

const standard: TimesFilter = { days: 28, part: "all", week: "all" }

/** The last 28 days of measured times, loaded once for an editor. Undefined while loading or when unavailable. */
export function useMeasuredTimes(enabled = true) {
  const [report, setReport] = useState<TimesReport>()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getTimes(standard, controller.signal).then(setReport).catch(() => {})
    return () => controller.abort()
  }, [enabled])
  return report
}
