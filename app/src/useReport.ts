import { useEffect, useState } from "react"
import { ApiError, request } from "./api"

/**
 * One report by address. The last result stays while the next loads, so the page keeps its place;
 * a new `live` value also reloads it. `current` says whether it answers the address shown now.
 * With `body`, already as JSON, it is asked by POST: for searches whose words must stay out of the address.
 */
export function useReport<T>(path: string, enabled: boolean, refresh: number, live?: unknown, body?: string) {
  const asked = path + (body ?? "")
  const [result, setResult] = useState<{ asked: string; data: T }>()
  // `gone`: the server answered that it does not exist, or no longer does.
  const [failure, setFailure] = useState<{ asked: string; gone: boolean }>()
  // Why the server refused, when it said so in words for the operator.
  const [problem, setProblem] = useState("")
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    request<T>(path, { signal: controller.signal, ...(body === undefined ? {} : { method: "POST", body }) }).then(data => {
      if (controller.signal.aborted) return
      setResult({ asked: path + (body ?? ""), data })
      setFailure(undefined)
    }).catch(reason => {
      if (controller.signal.aborted) return
      setFailure({ asked: path + (body ?? ""), gone: reason instanceof ApiError && reason.status === 404 })
      setProblem(reason instanceof ApiError && reason.status === 409 ? reason.message : "")
    })
    return () => controller.abort()
  }, [path, body, enabled, refresh, live])
  const failed = failure?.asked === asked
  return { data: result?.data, current: result?.asked === asked, failed, gone: failed && failure.gone, problem }
}
