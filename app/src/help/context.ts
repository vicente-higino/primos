import { createContext, use } from "react"
import type { Guide } from "./guides"

export const HelpContext = createContext<{ all: Guide[]; open: (place: string, guide?: Guide) => void } | null>(null)
export const useHelp = () => use(HelpContext)
