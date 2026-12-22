import { useEffect, useState } from "react"
import { ApiError, request } from "./api"

/**
 * One report by address. The last result stays while the next loads, so the page keeps its place;
 * a new `live` value also reloads it. `current` says whether it answers the address shown now.
 */
export function useReport<T>(path: string, enabled: boolean, refresh: number, live?: unknown) {
  const [result, setResult] = useState<{ path: string; data: T }>()
  const [failure, setFailure] = useState("")
  // Why the server refused, when it said so in words for the operator.
  const [problem, setProblem] = useState("")
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      setResult({ path, data })
      setFailure("")
    }).catch(reason => {
      if (controller.signal.aborted) return
      setFailure(path)
      setProblem(reason instanceof ApiError && reason.status === 409 ? reason.message : "")
    })
    return () => controller.abort()
  }, [path, enabled, refresh, live])
  return { data: result?.data, current: result?.path === path, failed: failure === path, problem }
}
