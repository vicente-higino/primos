import { useState } from "react"
import Button from "@mui/material/Button"
import { Notice } from "./Shell"
import { normalize } from "./search"
import { roleLabels, roleRules, roles, targetName, type PrintPanel, type PrinterConfig, type Role } from "./printing"
import { ChoiceGroup, CloseButton, Modal } from "./ui"
import { useStations } from "./useStations"

const prints: Record<Role, string> = {
  counter: "Pedido inteiro de Agora e Levar, comprovante, devolução e fechamento.",
  delivery: "Pedido inteiro de Entrega, com endereço e valor a cobrar.",
  kitchen: "Uma comanda por pedido, com acréscimos, correções e cancelamentos.",
}
const names: Record<Role, RegExp> = { counter: /caixa|balcao/, delivery: /entrega/, kitchen: /cozinha/ }

/** Start from the printers already named after their place. */
function guess(printers: PrinterConfig[]) {
  const picks: Partial<Record<Role, number>> = {}
  for (const role of roles) picks[role] = printers.find(p => names[role].test(normalize(p.name)) && !Object.values(picks).includes(p.id))?.id
  return picks
}

type Props = { data: PrintPanel; busy: boolean; error: string; close: () => void; create: () => void; submit: (command: object) => void }
export default function PrinterSetup({ data, busy, error, close, create, submit }: Props) {
  const { all } = useStations()
  const active = data.printers.filter(p => p.enabled)
  const [picks, setPicks] = useState(() => guess(active))
  const chosen = roles.map(role => active.find(p => p.id === picks[role]))
  const ready = chosen.every(Boolean)
  // Compartilhada only takes what no other printer does. Any other one goes on printing its own slips too.
  const repeats = active.filter(p => p.id !== 1 && !chosen.includes(p) && p.triggers.some(t => roles.some(role => roleRules(role, all).triggers.includes(t))))
  // A printer already used elsewhere moves here, and that place waits for another choice.
  const pick = (role: Role, id: number) => setPicks(now => ({ ...Object.fromEntries(roles.map(r => [r, now[r] === id ? undefined : now[r]])), [role]: id }))
  const apply = () => submit({ action: "arrange", ...Object.fromEntries(roles.map((role, i) => [role, { id: chosen[i]!.id, version: chosen[i]!.version }])) })
  return <Modal aria-label="Configuração pronta" variant="panel" onClose={close} onCancel={e => { if (busy) e.preventDefault() }}
    className="max-h-[min(94dvh,var(--visible-height,100dvh))] w-[min(640px,96vw)] [overflow-wrap:anywhere]">
    <header className="flex items-center justify-between px-4 pt-3">
      <h2 className="text-xl font-bold">Caixa, Entrega e Cozinha</h2>
      <CloseButton disabled={busy} onClick={close} />
    </header>
    <div className="grid gap-5 p-4">
      {active.length < roles.length ? <Notice severity="warning" action={<Button className="min-h-12" onClick={create}>Cadastrar impressora</Button>}>
        {active.length === 1 ? "Só 1 impressora ativa." : active.length + " impressoras ativas."} Cadastre as três antes de continuar.</Notice>
        : roles.map(role => <ChoiceGroup key={role} label={roleLabels[role]} hint={prints[role]} disabled={busy} maxButtons={6} value={String(picks[role] ?? "")}
          options={active.map(p => [String(p.id), p.name, { detail: targetName(p.target, data.agents) }] as const)} change={value => pick(role, Number(value))} />)}
      {ready && <Notice severity="info">As três impressoras perdem as regras atuais. Destino, bobina e vias continuam iguais.</Notice>}
      {ready && repeats.length > 0 && <Notice severity="warning">Também imprimem as mesmas vias: {repeats.map(p => p.name).join(", ")}. Pause ou ajuste para não repetir vias.</Notice>}
    </div>
    <footer className="sticky bottom-0 border-t border-rule bg-white p-4">
      {error && <Notice severity="error">{error}</Notice>}
      <Button variant="contained" color="success" className="min-h-12 w-full" disabled={busy || !ready} onClick={apply}>{busy ? "Salvando…" : "Aplicar configuração"}</Button>
    </footer>
  </Modal>
}
