import { useRef } from "react"

type Props = {
  label: string
  placeholder?: string
  value: string
  update: (text: string) => void
}

export default function SearchField({ label, placeholder, value, update }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return <div className="search-field">
    <input ref={input} type="search" aria-label={label} placeholder={placeholder ?? label}
      enterKeyHint="search" autoCapitalize="none" autoComplete="off" spellCheck={false}
      value={value} onChange={event => update(event.target.value)}
      onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }} />
    {value && <button type="button" onClick={() => {
      update("")
      input.current?.focus()
    }}>Limpar</button>}
  </div>
}
