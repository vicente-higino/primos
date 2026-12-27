import { useEffect, useEffectEvent, useRef, useState } from "react"
import { FilterButton } from "./ui"

let audio: AudioContext | undefined

/** Two short rising notes, made here so no sound file has to load. */
function chime() {
  if (audio?.state !== "running") return
  for (const [index, pitch] of [784, 1175].entries()) {
    const start = audio.currentTime + index * 0.22
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.type = "triangle"
    tone.frequency.value = pitch
    volume.gain.setValueAtTime(0.0001, start)
    volume.gain.exponentialRampToValueAtTime(0.7, start + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.5)
    tone.connect(volume).connect(audio.destination)
    tone.start(start)
    tone.stop(start + 0.55)
  }
}

function savedChoice(key: string, fallback: boolean) {
  try { return (localStorage.getItem(key) ?? (fallback ? "on" : "off")) === "on" }
  catch { return fallback }
}

/**
 * Plays a sound when a ticket the kitchen can work on joins the queue. Tickets already there when the screen opens
 * stay silent, and so does a change of station filter. Browsers hold sound until the first tap after a page load.
 */
export function useOrderSound({ tickets, heard, screen, initial }: {
  /** Every ticket on this screen that can be worked on now. */
  tickets: string[]
  /** Whether this ticket belongs to the station being shown. */
  heard?: (ticket: string) => boolean
  screen: "kds" | "kitchen" | "online" | "whatsapp"; initial: boolean
}) {
  const key = "primos-sound-" + screen
  const [on, setOn] = useState(() => savedChoice(key, initial))
  const [ready, setReady] = useState(audio?.state === "running")
  const known = useRef<Set<string>>(undefined)

  async function unlock() {
    try {
      audio ??= new AudioContext()
      if (audio.state !== "running") await audio.resume()
    } catch { /* no audio device: the button keeps asking for a tap */ }
    setReady(audio?.state === "running")
    // Tablets suspend sound when they lock; ask for a tap again.
    if (audio) audio.onstatechange = () => setReady(audio?.state === "running")
  }
  useEffect(() => {
    if (!on || ready) return
    // The sound button unlocks on its own click; doing it here too would turn that click into Desligar.
    const tap = (event: Event) => { if (!(event.target as Element).closest?.("[data-sound]")) void unlock() }
    window.addEventListener("pointerup", tap)
    window.addEventListener("keydown", tap)
    return () => { window.removeEventListener("pointerup", tap); window.removeEventListener("keydown", tap) }
  }, [on, ready])

  const list = [...tickets].sort().join("\n")
  const arrived = useEffectEvent((fresh: string[]) => { if (on && fresh.some(ticket => heard?.(ticket) ?? true)) chime() })
  useEffect(() => {
    const current = new Set(list ? list.split("\n") : [])
    const before = known.current
    known.current = current
    if (before) arrived([...current].filter(ticket => !before.has(ticket)))
  }, [list])

  async function toggle() {
    // Still waiting for its first tap: this one is it, so keep the sound on.
    const next = on && ready ? false : true
    setOn(next)
    try { localStorage.setItem(key, next ? "on" : "off") } catch { /* keep the choice until the page reloads */ }
    if (!next) return
    await unlock()
    chime()
  }
  return { on, ready, toggle }
}

export function SoundButton({ sound: { on, ready, toggle } }: { sound: ReturnType<typeof useOrderSound> }) {
  const waiting = on && !ready
  return <FilterButton data-sound className="min-h-12" tone="ok" pressed={on && ready} color={waiting ? "error" : undefined} onClick={() => void toggle()}>
    {waiting ? "Tocar para ativar o som" : on ? "Som ligado" : "Som desligado"}</FilterButton>
}
