import { useRef } from "react"
import Button from "@mui/material/Button"
import OutlinedInput from "@mui/material/OutlinedInput"

type Props = {
  label: string
  placeholder?: string
  value: string
  update: (text: string) => void
  className?: string
}

export default function SearchField({ label, placeholder, value, update, className = "" }: Props) {
  const input = useRef<HTMLInputElement>(null)
  // "search-field" stays for the layout rules of screens that are not migrated yet.
  return <div className={`search-field flex min-w-0 items-center gap-2 ${className}`}>
    <OutlinedInput inputRef={input} type="search" className="min-w-0 flex-1" value={value}
      placeholder={placeholder ?? label} onChange={event => update(event.target.value)}
      onKeyDown={event => {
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
