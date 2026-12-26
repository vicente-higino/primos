import { permissions } from "./staff"
import type { Permission } from "./permissions"
import { useLive } from "./live"
import { ChoiceGroup, Field, Loading } from "./ui"
import { useReport } from "./useReport"

export type ApproverRow = { login: string; locked: boolean }

/** Who can approve this, one tap each (owner decision, 2026-12-26). `needs`: the permissions it takes; those the person asking already has are not asked for. */
export default function ApproverField({ needs, value, change }: { needs: readonly Permission[]; value: string; change: (login: string) => void }) {
  const { staff, online } = useLive(), own = staff ? permissions(staff) : undefined
  const missing = needs.filter(p => !own?.[p])
  const { data, failed } = useReport<ApproverRow[]>("/api/approvers?for=" + (missing.length ? missing : needs).join(","), online, 0)
  // Without the list, the login can still be typed.
  if (failed && !data) return <Field label="Usuário de quem aprova" autoComplete="off" value={value}
    input={{ autoCapitalize: "none", spellCheck: false, maxLength: 32 }} onChange={e => change(e.target.value.trim().toLowerCase())} />
  if (!data) return <Loading row>Buscando quem pode aprovar…</Loading>
  if (!data.length) return <p role="alert" className="m-0 text-danger">Ninguém com PIN pode aprovar. Crie um PIN em uma tela geral.</p>
  return <ChoiceGroup label="Quem aprova" maxButtons={6} placeholder="Escolha quem aprova" value={value} change={change}
    options={data.map(a => [a.login, a.login, a.locked ? { disabled: true, detail: "PIN bloqueado" } : {}] as const)} />
}
