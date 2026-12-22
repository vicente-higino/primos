import type { ReactNode } from "react"
import { icons, type IconName } from "./payments"

// Drawn here, so they show without internet.
const shapes: Record<IconName, ReactNode> = {
  cash: <><rect x="2.5" y="6" width="19" height="12" rx="1.5" /><circle cx="12" cy="12" r="2.7" /><path d="M5.5 9v6M18.5 9v6" /></>,
  pix: <><path d="M12 3.2 20.8 12 12 20.8 3.2 12z" /><path d="m8 8 4 4 4-4M8 16l4-4 4 4" /></>,
  card: <><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 9.5h19M6 15h4" /></>,
  voucher: <><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z" /><path d="M14 6v12" strokeDasharray="2 2" /></>,
  wallet: <><path d="M4 7.5V18a2 2 0 0 0 2 2h14V8H6a2 2 0 0 1 0-4h12v4" /><circle cx="16.5" cy="14" r="1" /></>,
  bank: <><path d="M3 9.5 12 4l9 5.5zM4 20h16M6 10v7M10 10v7M14 10v7M18 10v7" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 20.5c1-4.5 4.3-6 8-6s7 1.5 8 6" /></>,
  other: <><path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21z" /><path d="M8.5 8h7M8.5 12h7" /></>,
}

export default function PaymentIcon({ name, className = "" }: { name: string; className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"
    className={`shrink-0 ${className}`}>{shapes[name in icons ? name as IconName : "other"]}</svg>
}
