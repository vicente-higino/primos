import { useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import type { PointMachine } from "./machineCharge"
import type { PaymentSettings, TerminalSettings } from "./payments"
import { ledgerLine } from "./styles"
import { ChoiceGroup, Loading } from "./ui"
import { usePolling } from "./usePolling"

const modes: Record<PointMachine["mode"], string> = { integrated: "Recebe do Caixa", alone: "Valor digitado nela", unknown: "Modo desconhecido" }

/** Connects one registered machine to the one in the Mercado Pago account. */
export default function MachineConnect({ row, settings, online, saved, close }: { row: TerminalSettings; settings: PaymentSettings; online: boolean; saved: (settings: PaymentSettings) => void; close: () => void }) {
  const [refresh, setRefresh] = useState(0)
  const [chosen, setChosen] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState<{ on: boolean; alone: boolean }>()
  const [asked, setAsked] = useState(false)
  const { data, failed } = usePolling<{ machines: PointMachine[] }>("/api/payments/machines", online && !row.machineId && !done, 0, refresh)
  async function send(machineId: string | null) {
    setBusy(true)
    setError("")
    try {
      const result = await request<{ alone: boolean; settings: PaymentSettings }>("/api/payments/machines", { method: "POST", body: JSON.stringify({ terminalId: row.id, version: row.version, machineId }) })
      setDone({ on: !!machineId, alone: result.alone })
      saved(result.settings)
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível salvar.") } finally { setBusy(false) }
  }
  if (done) return <div className="grid gap-4">
    <div role="status" className="grid gap-1 border-0 border-s-4 border-solid border-ok bg-green-50 p-3.5"><strong>{done.on ? "Cobrança automática ligada" : "Cobrança automática desligada"}</strong>
      <span>{done.alone ? "Desligue e ligue a maquininha agora." : "O Mercado Pago não respondeu. Na maquininha, abra Mais opções, Configurações, Modo de vinculação e desative Vinculado ao ponto de venda."}</span></div>
    <Button variant="contained" color="primary" onClick={close}>Entendi</Button>
  </div>
  const problem = error && <p role="alert" className="m-0 text-danger">{error}</p>
  if (row.machineId) return <div className="grid gap-4">
    <div className={ledgerLine}><span>Mercado Pago</span><b className="[overflow-wrap:anywhere]">{row.machineId}</b></div>
    {problem}
    <Button color="error" disabled={busy || !online} onClick={() => void send(null)}>Desligar cobrança automática</Button>
  </div>
  if (failed) return <div className="grid gap-4"><p role="alert" className="m-0 text-danger">Não foi possível ler as maquininhas. Confira a internet e o access token em Integrações → Mercado Pago.</p>
    <Button disabled={!online} onClick={() => setRefresh(n => n + 1)}>Tentar novamente</Button></div>
  if (!data) return <Loading>Buscando as maquininhas no Mercado Pago…</Loading>
  const free = data.machines.filter(m => !m.terminalId), used = data.machines.filter(m => m.terminalId)
  return <div className="grid gap-4">
    {free.length ? <ChoiceGroup label="Qual é esta maquininha?" maxButtons={6} value={chosen} change={id => { setChosen(id); setAsked(false) }}
      className="[&_button]:basis-[14rem]! [&_button]:min-w-0 [&_button]:[overflow-wrap:anywhere]! [&_small]:tabular-nums"
      options={free.map(m => [m.id, m.model, { detail: m.serial }] as const)} />
      : <p role="status">{used.length ? "Todas as maquininhas da conta já estão ligadas." : "Nenhuma maquininha nesta conta do Mercado Pago."}</p>}
    {chosen && <div className={ledgerLine}><span>Agora</span><b>{modes[free.find(m => m.id === chosen)?.mode ?? "unknown"]}</b></div>}
    {used.map(m => <div key={m.id} className={ledgerLine + " [overflow-wrap:anywhere]"}><span>{m.model} · {m.serial}</span><b>{settings.terminals.find(t => t.id === m.terminalId)?.name}</b></div>)}
    {problem}
    {asked && <p role="alert" className="m-0">{row.name} passa a receber os valores do Caixa. Não ligue se um entregador digita valores nela.</p>}
    {free.length > 0 && <Button variant="contained" color="primary" disabled={!chosen || busy || !online} onClick={() => asked ? void send(chosen) : setAsked(true)}>{busy ? "Ligando…" : asked ? "Confirmar e ligar" : "Ligar cobrança automática"}</Button>}
  </div>
}
