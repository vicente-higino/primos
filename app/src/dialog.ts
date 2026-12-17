// Keep the scroll area between the heading and actions when a mobile keyboard opens.
export function openDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  dialog.showModal()
  const viewport = window.visualViewport
  function resize() {
    if (!dialog || !viewport) return
    dialog.style.setProperty("--visible-height", viewport.height + "px")
    dialog.style.top = viewport.offsetTop + "px"
    dialog.style.bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px"
    // Rotation or keyboard resize can leave the focused input behind the action bar.
    requestAnimationFrame(() => {
      const field = document.activeElement
      if (dialog?.open && field instanceof HTMLElement && dialog.contains(field) &&
          field.matches("input, select, textarea")) field.scrollIntoView({block:"nearest",inline:"nearest"})
    })
  }
  resize()
  viewport?.addEventListener("resize", resize)
  viewport?.addEventListener("scroll", resize)
  return () => {
    viewport?.removeEventListener("resize", resize)
    viewport?.removeEventListener("scroll", resize)
    dialog.close()
  }
}
