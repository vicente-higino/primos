import { useLayoutEffect, type RefObject } from "react"

/**
 * Tells the panes how much of the screen is theirs: --above is what comes before them, whatever notices are shown, and
 * --visible what the on-screen keyboard leaves, which iOS says only here. CSS works out the rest.
 */
export function useRoom(panes: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const measure = () => {
      const box = panes.current
      if (!box) return
      box.style.setProperty("--above", Math.round(box.getBoundingClientRect().top + window.scrollY) + "px")
      // Zoomed in with two fingers the visual part is small too, and then nothing should move.
      const view = window.visualViewport
      if (view && view.scale === 1) box.style.setProperty("--visible", Math.round(view.height) + "px")
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(document.body)
    window.addEventListener("resize", measure); window.visualViewport?.addEventListener("resize", measure)
    return () => { watch.disconnect(); window.removeEventListener("resize", measure); window.visualViewport?.removeEventListener("resize", measure) }
  })
}
