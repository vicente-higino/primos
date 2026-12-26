import { useState } from "react"
import { cleanName } from "./model"

const rows = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"], tall = "min-h-16! text-[1.2rem]!"
/** Asks what to call the customer by. The letters are here because a Totem may have no keyboard of its own; a real one also works. */
export default function Name({ value, change, blocked, label, next }: { value: string; change: (name: string) => void; blocked: boolean; /** What going on does. */ label: string; next: (name: string) => void }) {
  const [name, setName] = useState(value), write = (text: string) => { const next = text.replace(/^\s+/, "").slice(0, 40); setName(next); change(next) }, clean = cleanName(name)
  // As people write it: the letters on screen are capitals.
  const type = (letter: string) => write(name + (!name || name.endsWith(" ") ? letter : letter.toLowerCase()))
  const key = "min-h-14 min-w-0 flex-1 rounded-xl! border! border-solid! border-[#8795a3]! bg-white! text-[1.3rem]! font-bold!"
  return <form onSubmit={event => { event.preventDefault(); if (clean && !blocked) next(clean) }}>
    <h2 id="totem-name" className="mt-4!">Como podemos te chamar?</h2>
    <div className="field"><input aria-labelledby="totem-name" className="min-h-16! text-center text-[1.6rem]! font-bold" value={name} onChange={event => write(event.target.value)} inputMode="none" autoComplete="off" autoCapitalize="words" spellCheck={false} maxLength={40} enterKeyHint="next" /></div>
    <div className="mt-4 grid gap-1.5" role="group" aria-label="Letras">{rows.map(row => <div key={row} className="flex justify-center gap-1.5">{[...row].map(l => <button key={l} type="button" className={key} onClick={() => type(l)}>{l}</button>)}</div>)}
      <div className="flex gap-1.5"><button type="button" className={key} onClick={() => write(name + " ")}>Espaço</button><button type="button" className={key} disabled={!name} onClick={() => write(name.slice(0, -1))}>Apagar</button></div></div>
    <div className="mt-6 grid gap-3"><button type="submit" className={"button primary " + tall} disabled={blocked || !clean}>{label}</button><button type="button" className={"button " + tall} disabled={blocked} onClick={() => { write(""); next("") }}>Pular</button></div>
  </form>
}
