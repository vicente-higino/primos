import { useEffect, useId, useRef, type AnchorHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react"
import type { Picture } from "../src/store/config.ts"
import { embedded, pictureUrl } from "./api.ts"
import { back, go } from "./route.ts"
import { round, type Spot } from "./spot.ts"

/** A real address, so it opens in a new tab and can be shared, handled without reloading the page. */
export function Link({ to, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return <a {...props} href={embedded ? undefined : to} role={embedded ? "link" : undefined} tabIndex={embedded ? 0 : undefined} onKeyDown={embedded ? event => { if (event.key === "Enter") event.currentTarget.click() } : undefined} onClick={event => {
    props.onClick?.(event)
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(to)
  }} />
}
export function Photo({ picture, sizes, eager, className = "" }: { picture: Picture; sizes: string; eager?: boolean; className?: string }) {
  const url = pictureUrl(picture.id, 640)
  return url ? <img className={"photo " + className} src={url} srcSet={embedded ? undefined : [320, 640, 1280].map(w => `${pictureUrl(picture.id, w)} ${w}w`).join(", ")} sizes={sizes} alt={picture.alt} loading={eager ? "eager" : "lazy"} decoding="async" style={{ objectPosition: `${picture.x}% ${picture.y}%` }} /> : null
}
export function Top({ title, fallback = "/", children }: { title: string; fallback?: string; children?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  // Screen readers start at the new page's title, as after a real page change.
  useEffect(() => { document.title = title; heading.current?.focus({ preventScroll: true }) }, [title])
  return <header className="top"><button type="button" className="icon" aria-label="Voltar" onClick={() => back(fallback)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button><h1 ref={heading} tabIndex={-1}>{title}</h1>{children}</header>
}
export function Stepper({ value, change, min = 1, max = 99, name }: { value: number; change: (n: number) => void; min?: number; max?: number; name: string }) {
  return <div className="stepper" role="group" aria-label={"Quantidade de " + name}><button type="button" aria-label={"Menos " + name} disabled={value <= min} onClick={() => change(value - 1)}>−</button><output aria-live="polite">{value}</output><button type="button" aria-label={"Mais " + name} disabled={value >= max} onClick={() => change(value + 1)}>+</button></div>
}
export function Choice({ on, label, detail, disabled, multiple, pick }: { on: boolean; label: ReactNode; detail?: ReactNode; disabled?: boolean; multiple?: boolean; pick: () => void }) {
  return <button type="button" className="choice" role={multiple ? "checkbox" : "radio"} aria-checked={on} disabled={disabled} onClick={pick}><span className="mark" data-multiple={multiple || undefined} /><span className="grow">{label}</span>{detail && <span className="detail">{detail}</span>}</button>
}
/** A labelled field. Its problem is announced as a description, so the name of the field never changes. */
export function Entry({ label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const id = useId()
  return <div className="field" data-wrong={!!error || undefined}><label><span>{label}</span><input {...props} aria-invalid={!!error} aria-describedby={error ? id : undefined} /></label>{error && <small id={id} role="alert">{error}</small>}</div>
}
export const Notice = ({ tone = "info", children, action }: { tone?: "info" | "warn" | "bad"; children: ReactNode; action?: ReactNode }) => <div className={"notice " + tone} role={tone === "bad" ? "alert" : "status"}><div>{children}</div>{action}</div>
/** A page with nothing to show yet, and the way out of it. */
export const Empty = ({ title, replace }: { title: string; replace?: boolean }) => <main className="center"><h2>{title}</h2><button type="button" className="button primary" onClick={() => go("/", replace)}>Ver o cardápio</button></main>
/** A turning wheel, centred, with a short line that says what is being fetched. */
export const Loading = ({ children }: { children: ReactNode }) => <div className="loading" role="status"><span className="spin" aria-hidden="true" /><p>{children}</p></div>
/** Marks and nudges the point of the map, for whoever cannot tap with precision. */
export function Nudge({ point, center, pick }: { point: Spot | null; center: () => Spot | undefined; pick: (p: Spot) => void }) {
  const move = (dLat: number, dLng: number) => { const c = point ?? center(); if (c) pick(round({ lat: c.lat + dLat, lng: c.lng + dLng })) }
  return <div className="pills" role="group" aria-label="Ajustar o ponto">{!point && <button type="button" onClick={() => move(0, 0)}>Marcar o centro</button>}{point && ([["↑", "Norte", .0001, 0], ["↓", "Sul", -.0001, 0], ["←", "Oeste", 0, -.0001], ["→", "Leste", 0, .0001]] as const).map(([sign, name, a, b]) => <button key={name} type="button" aria-label={"Mover para " + name} onClick={() => move(a, b)}>{sign}</button>)}</div>
}
/** Paragraphs of plain text. What a manager typed is never read as markup. */
export const Prose = ({ text }: { text: string }) => <>{text.split(/\n{2,}/).map((p, i) => <p key={i} className="prose">{p}</p>)}</>
