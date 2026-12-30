import type { ReactNode } from "react"
import { whoFill, type Kind, type whoHas } from "./who"

const drawn: Record<Kind, ReactNode> = {
  robot: <><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M1.5 12v3M22.5 12v3M9.5 16h5" /><circle cx="12" cy="3.5" r="1" /><path d="M9 12v.5M15 12v.5" strokeWidth="2.8" /></>,
  you: <><circle cx="12" cy="8" r="4" /><path d="M4 20.5c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 20.5c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  nobody: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  off: <><circle cx="12" cy="12" r="9" /><path d="m5.8 5.8 12.4 12.4" /></>,
}
export const WhoIcon = ({ kind, className = "size-5" }: { kind: Kind; className?: string }) =>
  <svg aria-hidden="true" viewBox="0 0 24 24" className={"shrink-0 " + className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{drawn[kind]}</svg>

/** Seen at a glance by its icon and fill, and read by its words. */
export const Who = ({ kind, text }: ReturnType<typeof whoHas>) =>
  <span data-who={kind} className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-sm font-semibold ${whoFill[kind]}`}><WhoIcon kind={kind} />{text}</span>
