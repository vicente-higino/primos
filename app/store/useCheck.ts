import { useEffect, useState } from "react"
import type { Check, CheckInput } from "../src/store/model.ts"
import { api, ApiError, preview } from "./api.ts"
import { linked } from "./linked.ts"

/** What an order started in WhatsApp may have: no table and nothing of an account. */
export const linkedCart = ({ kind, lines, codes, point, method, prepay, slot }: CheckInput) => ({ kind, lines, codes, point, method, ...(prepay ? { prepay } : {}), slot })
/** The restaurant's own answer about the cart: prices, offers, fee, times and what stops it. Asked again after each change. */
export function useCheck(input: CheckInput | null, refresh: number) {
  const key = input && input.lines.length && !preview ? JSON.stringify(input) : ""
  const [result, setResult] = useState<{ key: string; check: Check }>(), [failure, setFailure] = useState<{ key: string; error: ApiError }>()
  useEffect(() => {
    if (!key) return
    let live = true
    const timer = setTimeout(() => { (linked ? api<Check>("whatsapp/check", linkedCart(JSON.parse(key))) : api<Check>("check", JSON.parse(key))).then(check => { if (live) { setResult({ key, check }); setFailure(undefined) } }, error => { if (live) setFailure({ key, error }) }) }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [key, refresh])
  return { check: key ? result?.check : undefined, current: !!key && result?.key === key && failure?.key !== key, error: failure?.key === key ? failure.error : undefined }
}
