import { useEffect, useState } from "react"

export default function FullscreenButton({ enterOnly = false }: { enterOnly?: boolean }) {
  const [full, setFull] = useState(Boolean(document.fullscreenElement))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", sync)
    return () => document.removeEventListener("fullscreenchange", sync)
  }, [])
  if (!document.fullscreenEnabled || (enterOnly && full)) return null
  async function toggle() {
    try {
      if (full) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return <>
    <button type="button" onClick={toggle}>{full ? "Sair da tela cheia" : "Tela cheia"}</button>
    {failed && <span role="alert">Tela cheia indisponível neste navegador.</span>}
  </>
}
