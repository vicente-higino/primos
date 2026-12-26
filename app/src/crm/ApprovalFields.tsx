import ApproverField from "../ApproverField"
import type { Permission } from "../permissions"
import { Field } from "../ui"

/** Who may already give discounts only asks when one passes the limit of Promoções. */
export const discountNeeds = (own: Partial<Record<Permission, boolean>>): Permission[] => [own["orders.discount"] ? "promotions.override" : "orders.discount"]
export type Approver = { login: string; pin: string }
/** Another employee approves with login and PIN. The server checks both; the PIN is never kept. */
export default function ApprovalFields({ value, change, title = "Aprovação do desconto", needs }: { title?: string; /** Shows who can approve as buttons. Without it, as on a kitchen screen where nobody is signed in, the login is typed. */ needs?: readonly Permission[]; value: Approver; change: (value: Approver) => void }) {
  return <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-3 border-0 p-0 pb-2">
    <legend className="float-left col-span-full mb-1 w-full font-bold">{title}</legend>
    {needs ? <div className="col-span-full"><ApproverField needs={needs} value={value.login} change={login => change({ ...value, login })} /></div> : <Field label="Usuário" autoComplete="off" value={value.login} input={{ autoCapitalize: "none", spellCheck: false, maxLength: 32 }} onChange={e => change({ ...value, login: e.target.value.trim().toLowerCase() })} />}
    <Field label="PIN" type="password" autoComplete="off" value={value.pin} input={{ inputMode: "numeric", pattern: "[0-9]*", maxLength: 8 }} onChange={e => change({ ...value, pin: e.target.value.replace(/\D/g, "").slice(0, 8) })} />
  </fieldset>
}
