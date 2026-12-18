// Shared Tailwind class lists for patterns that are not components.

/** White card used for tickets and list rows. */
export const card = "flex flex-col rounded-md border border-rule bg-white p-4 [overflow-wrap:anywhere]"

/** Secondary actions under a section; collapses when empty. */
export const actionLine = "my-3 flex min-h-12 flex-wrap items-center justify-between gap-3 empty:hidden"

/** Disclosure summary sized for touch. */
export const summaryClass = "min-h-12 cursor-pointer touch-manipulation py-3 font-semibold text-ok"

/** Tone for order and station states. */
export const stateTone: Record<string, string> = { preparing: "text-info", ready: "text-ok" }

/** Two fields side by side, stacked on phones. */
export const formRow = "grid grid-cols-2 gap-3 max-[660px]:grid-cols-1"

/** Stacked content of a review or confirmation dialog. */
export const reviewContent = "grid grid-cols-[minmax(0,1fr)] gap-4 [overflow-wrap:anywhere]"

/** Grid for the full-screen order workspace: heading, scrolling body and checkout bar. */
export const entryForm = "grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] [overflow-wrap:anywhere] [--space:clamp(12px,2vw,24px)]"

/** Dialog heading row with a close button. */
export const modalHeading = "flex items-center justify-between gap-3"

/** Sticky action bar at the bottom of a scrolling dialog. */
export const modalActions = "sticky -bottom-[22px] flex items-center justify-between gap-3 border-0 border-t border-solid border-rule bg-white py-2.5 max-[660px]:-bottom-4 max-[660px]:flex-wrap max-[660px]:[&_button]:flex-auto"

/** Two-column cash and statement layout; stacks on phones. */
export const cashLayout = "clear-both grid max-w-[1080px] grid-cols-2 items-start gap-6 max-[760px]:grid-cols-1"

/** White panel with a strong top rule. */
export const panel = "border-0 border-t-2 border-solid border-current bg-white p-[clamp(14px,2vw,26px)] [overflow-wrap:anywhere]"

/** Vertical form stack. */
export const stack = "m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[18px] border-0 p-0"

/** Label and amount on one ruled line. */
export const ledgerLine = "flex flex-wrap items-baseline justify-between gap-1.5 border-0 border-t border-solid border-rule py-[9px] [&_strong]:text-[1.25rem]"
