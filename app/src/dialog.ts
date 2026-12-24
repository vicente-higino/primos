function dismissOnBackdrop(dialog: HTMLDialogElement) {
  if ("closedBy" in HTMLDialogElement.prototype) {
    dialog.closedBy = "any"
    return
  }

  // Older browsers report the backdrop and the dialog padding as the same target.
  function outside(event: MouseEvent) {
    if (event.target !== dialog) return false
    const box = dialog.getBoundingClientRect()
    return event.clientX < box.left || event.clientX >= box.right ||
      event.clientY < box.top || event.clientY >= box.bottom
  }
  let startedOutside = false
  function start(event: PointerEvent) {
    startedOutside = event.isPrimary && event.button === 0 && outside(event)
  }
  function finish(event: MouseEvent) {
    const dismiss = startedOutside && outside(event)
    startedOutside = false
    if (dismiss) dialog.dispatchEvent(new Event("cancel", { cancelable: true }))
  }
  dialog.addEventListener("pointerdown", start)
  dialog.addEventListener("click", finish)
  return () => {
    dialog.removeEventListener("pointerdown", start)
    dialog.removeEventListener("click", finish)
  }
}

// Keep the scroll area between the heading and actions when a mobile keyboard opens.
export function openDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return
  const cleanup = dismissOnBackdrop(dialog)
  dialog.showModal()
  // A "?" beside the title comes first, but the first field or action keeps the focus.
  if (document.activeElement?.matches("[data-help]")) dialog.querySelector<HTMLElement>(":is(input, select, textarea, button):enabled:not([data-help])")?.focus()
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
    cleanup?.()
    viewport?.removeEventListener("resize", resize)
    viewport?.removeEventListener("scroll", resize)
    dialog.close()
  }
}
