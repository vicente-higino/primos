import { useEffect, useState } from "react"
import { ApiError, request } from "./api"

export function usePolling<T>(path: string, online: boolean, interval: number, refresh = 0) {
  const [result, setResult] = useState<{ path: string; value: T }>()
  const [failed, setFailed] = useState(false)
  /** HTTP status of the last failure. Undefined when the server did not answer. */
  const [status, setStatus] = useState<number>()
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number
    async function read() {
      try {
        const value = await request<T>(path, { signal })
        if (!signal.aborted) {
          setResult({ path, value })
          setFailed(false)
          setStatus(undefined)
        }
      } catch (error) {
        if (!signal.aborted) {
          setFailed(true)
          setStatus(error instanceof ApiError ? error.status : undefined)
        }
      }
      if (interval && !signal.aborted) timer = window.setTimeout(read, interval)
    }
    void read()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [online, path, interval, refresh])
  return { data: result?.path === path ? result.value : undefined, failed, status }
}
