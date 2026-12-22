import { useContext, useMemo } from "react"
import { LiveContext } from "./live"
import { choices, defaultPayments, methodName, type Sale } from "./payments"

/** The payment methods in force, renewed with every live update, and which ones this employee can use for a sale. */
export function usePayments() {
  const live = useContext(LiveContext)
  const config = live?.payments ?? defaultPayments
  const role = live?.staff?.role
  return useMemo(() => ({
    config,
    /** Current name of any method, archived ones included. Receipts carry the name they were made with; prefer that. */
    methodName: (id: string) => methodName(config, id),
    /** Methods this employee can record now for this kind of sale. */
    methodsFor: (sale: Sale) => choices(config, sale, role),
    /** Methods that can be agreed for later, whoever receives. */
    plansFor: (sale: Sale) => choices(config, sale).filter(m => m.category !== "customerCredit"),
  }), [config, role])
}
