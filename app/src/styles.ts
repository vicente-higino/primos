// Shared Tailwind class lists for patterns that are not components.

/** White card used for tickets and list rows. */
export const card = "flex flex-col rounded-md border border-rule bg-white p-4 [overflow-wrap:anywhere]"

/** Secondary actions under a section; collapses when empty. */
export const actionLine = "my-3 flex min-h-12 flex-wrap items-center justify-between gap-3 empty:hidden"

/** Disclosure summary sized for touch. */
export const summaryClass = "min-h-12 cursor-pointer touch-manipulation py-3 font-semibold text-ok"

/** Tone for order and station states. */
export const stateTone: Record<string, string> = { preparing: "text-info", ready: "text-ok" }
