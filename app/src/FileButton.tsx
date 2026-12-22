import { useId, useRef } from "react"
import Button from "@mui/material/Button"

/** A button that opens the file picker. The input stays out of the tab order; the button is the control. */
export default function FileButton({ children, accept, disabled, pick }: { children: string; accept: string; disabled: boolean; pick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  return <>
    <input ref={input} id={id} type="file" accept={accept} hidden aria-label={children} onChange={event => {
      const file = event.target.files?.[0]
      // Picking the same file again must fire another change.
      event.target.value = ""
      if (file) pick(file)
    }} />
    <Button type="button" disabled={disabled} onClick={() => input.current?.click()}>{children}</Button>
  </>
}
