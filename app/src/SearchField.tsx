import { useRef, type KeyboardEvent, type Ref } from "react"
import Button from "@mui/material/Button"
import OutlinedInput from "@mui/material/OutlinedInput"

type Props = {
  label: string
  placeholder?: string
  value: string
  update: (text: string) => void
  className?: string
  /** Runs before the default keys; preventDefault replaces them. */
  onKey?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  /** Finds the input for shortcuts that focus it. */
  field?: Ref<HTMLDivElement>
}

export default function SearchField({ label, placeholder, value, update, className = "", onKey, field }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return <div ref={field} className={`flex min-w-0 items-center gap-2 ${className}`}>
    <OutlinedInput inputRef={input} type="search" className="min-w-0 flex-1" value={value}
      placeholder={placeholder ?? label} onChange={event => update(event.target.value)}
      onKeyDown={event => {
        onKey?.(event)
        if (event.defaultPrevented) return
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      slotProps={{ input: {
        "aria-label": label, enterKeyHint: "search", autoCapitalize: "none", autoComplete: "off", spellCheck: false,
        className: "[&::-webkit-search-cancel-button]:hidden",
      } }} />
    {value && <Button onClick={() => {
      update("")
      input.current?.focus()
    }}>Limpar</Button>}
  </div>
}
