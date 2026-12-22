import { expect, type Locator, type Page } from "@playwright/test"

type Stop = { name: string; problem: string }

/** Presses Tab until focus leaves the page or repeats, noting stops that are hidden, covered or without a focus mark. */
export async function walk(page: Page, limit = 90) {
  const stops: Stop[] = []
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab")
    // Focus styles fade in.
    await page.waitForTimeout(40)
    const stop = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null
      if (!element || element === document.body) return null
      if (element.dataset.walked) return null
      element.dataset.walked = "yes"
      const box = element.getBoundingClientRect()
      const name = (element.getAttribute("aria-label") || element.textContent || element.getAttribute("placeholder") || element.tagName).trim().slice(0, 50)
      const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(box.top + Math.min(box.height / 2, 24), 0), innerHeight - 1)
      const hit = document.elementFromPoint(x, y)
      const outside = box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth
      const marked = (node: Element | null) => { if (!node) return false; const s = getComputedStyle(node); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none" }
      const field = element.closest(".MuiInputBase-root")
      const border = field?.querySelector("fieldset")
      const visible = marked(element) || marked(field) || (!!border && parseFloat(getComputedStyle(border).borderTopWidth) >= 2)
      return { name, problem: outside ? "off screen" : hit && !element.contains(hit) && !hit.contains(element) && !field?.contains(hit) ? "covered by " + hit.tagName + " " + (hit.textContent ?? "").slice(0, 30)
        : !visible ? "no focus mark" : "" }
    })
    if (!stop) break
    stops.push(stop)
  }
  return stops
}
export const problems = (stops: Stop[]) => stops.filter(stop => stop.problem)

/** For enabled controls: disabled buttons ignore hit tests. The whole control is on screen and nothing covers its corners, such as an action bar or the dialog's own edge. */
export async function uncovered(target: Locator) {
  await expect.poll(() => target.evaluate(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    return [[left + 6, top + 6], [right - 6, bottom - 6]].every(([x, y]) => {
      const hit = document.elementFromPoint(x, y)
      return !!hit && element.contains(hit)
    })
  })).toBe(true)
}
