import { Field } from "../ui"

export type Approver = { login: string; pin: string }
/** Another employee approves with login and PIN. The server checks both; the PIN is never kept. */
export default function ApprovalFields({ value, change, title = "Aprovação do desconto", who = "Usuário de quem aprova" }: { title?: string; who?: string; value: Approver; change: (value: Approver) => void }) {
  return <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-3 border-0 p-0 pb-2">
    <legend className="float-left col-span-full mb-1 w-full font-bold">{title}</legend>
    <Field label={who} autoComplete="off" value={value.login} input={{ autoCapitalize: "none", spellCheck: false, maxLength: 32 }} onChange={e => change({ ...value, login: e.target.value.trim().toLowerCase() })} />
    <Field label="PIN" type="password" autoComplete="off" value={value.pin} input={{ inputMode: "numeric", pattern: "[0-9]*", maxLength: 8 }} onChange={e => change({ ...value, pin: e.target.value.replace(/\D/g, "").slice(0, 8) })} />
  </fieldset>
}
