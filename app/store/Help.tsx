import { useState } from "react"
import type { Track } from "../src/store/model.ts"
import { helpText, topicsOf, whatsLink } from "./whatsapp.ts"
import { useStore } from "./store.ts"

/** Talks to the restaurant about this order, with the message already written. */
export function Help({ track }: { track: Track }) {
  const { view } = useStore(), [open, setOpen] = useState(false)
  if (!view.whatsapp && !view.phone) return null
  return <section className="help"><h2>Precisa de ajuda?</h2><div className="buttons">{view.whatsapp && <button type="button" className="button whats" aria-expanded={open} aria-controls="help-topics" onClick={() => setOpen(!open)}>Falar no WhatsApp</button>}{view.phone && <a className="button" href={"tel:" + view.phone.replace(/[^\d+]/g, "")}>Ligar {view.phone}</a>}</div>
    {view.whatsapp && <div id="help-topics" hidden={!open}><h3>Qual é o assunto?</h3><ul className="topics">{topicsOf(track).map(t => <li key={t.label}><a className="button" href={whatsLink(view.whatsapp, helpText(track, t))} target="_blank" rel="noopener noreferrer">{t.label}</a></li>)}</ul></div>}</section>
}
