import { createContext, useContext, useState, type ReactNode } from "react"

/** True once the drawing was seen: from then on, what appears in it drops into place. Off on the menu and in Gestão. */
export const Motion = createContext(false)
export function Drops({ children }: { children: ReactNode }) {
  const moving = useContext(Motion), [enters] = useState(moving)
  return <g className={enters ? "drops" : undefined}>{children}</g>
}
