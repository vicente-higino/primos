import { useEffect, useState } from "react"
import { request } from "./api"

/**
 * One report by address. The last result stays while the next loads, so the page keeps its place;
 * a new `live` value also reloads it. `current` says whether it answers the address shown now.
 */
export function useReport<T>(path: string, enabled: boolean, refresh: number, live?: unknown) {
  const [result, setResult] = useState<{ path: string; data: T }>()
  const [failure, setFailure] = useState("")
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      setResult({ path, data })
      setFailure("")
    }).catch(() => { if (!controller.signal.aborted) setFailure(path) })
    return () => controller.abort()
  }, [path, enabled, refresh, live])
  return { data: result?.data, current: result?.path === path, failed: failure === path }
}
