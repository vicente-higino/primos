import { useEffect, useEffectEvent, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { getServerHealth, request } from "./api"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { managementPanel, reviewContent, rowActions, summaryClass } from "./styles"
import { Modal } from "./ui"
import { activityText, explainUpdate, updateFailure, type UpdateView } from "./updates"

const endpoint = "/api/data/update"
const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const reason = (error: unknown) => error instanceof Error ? error.message : "Não foi possível concluir."

export default function UpdatePanel({ locked }: { locked: boolean }) {
  const { orders, online } = useLive()
  const [view, setView] = useState<UpdateView>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState(false)
  // Set once the installation starts. The server goes away and comes back while this page waits.
  const [installing, setInstalling] = useState(false)
  const open = orders.filter(order => !order.canceled && order.status !== "completed").length

  const load = useEffectEvent(async () => {
    try {
      const next = await request<UpdateView>(endpoint)
      setView(next)
      if (next.phase === "installing") setInstalling(true)
      else if (installing) location.reload()
    } catch {
      // The new server answers this before anyone's session is checked.
      if (installing && view && await getServerHealth().then(health => health.version !== view.version, () => false)) location.reload()
    }
  })
  const active = installing || !!view && view.phase !== "idle"
  useEffect(() => {
    void load()
    if (!active) return
    const timer = window.setInterval(() => void load(), 1500)
    return () => window.clearInterval(timer)
  }, [active, online])

  async function run(action: () => Promise<UpdateView>) {
    if (busy) return
    setBusy(true)
    setError("")
    try { setView(await action()) } catch (failure) { setError(reason(failure)) } finally { setBusy(false) }
  }
  if (!view) return null
  const { available, last } = view, failure = updateFailure(last, view.version), ended = failure && explainUpdate(failure)
  // Until the helper changes the version, Primos stays open and the restaurant goes on.
  const preparing = online && (view.step === "checking" || view.step === "assembling")
  const progress = !installing ? `Baixando ${view.percent}%` : preparing ? view.step === "assembling" ? `Preparando os arquivos ${view.percent}%` : "Conferindo os arquivos" : "Instalando. Não desligue este computador."
  const measured = !installing || preparing && view.step === "assembling"
  return <section aria-label="Versão do Primos" className={managementPanel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Typography variant="h2">Versão em uso {view.version}</Typography>
      {view.ready && !active && <Button disabled={busy || locked}
        onClick={() => void run(() => request(endpoint + "/check", { method: "POST" }))}>{busy ? "Procurando…" : "Procurar atualizações"}</Button>}
    </div>
    {!view.ready && !locked && <p>Atualizações só no Primos instalado pelo instalador do Windows.</p>}
    {error && <Notice severity="error">{error}</Notice>}
    {!active && ended && <div className="mt-4"><Notice severity={failure.outcome === "failed" ? "warning" : "error"} role="alert">
      <div className="grid gap-2">
        <b>{ended.title}</b>
        <span>{ended.why}</span>
        <span>{ended.data}</span>
        <b>{ended.next}</b>
        <small>Tentativa em {when(failure.at)}</small>
        {failure.problem && <details><summary className={summaryClass}>Detalhes para o suporte</summary><span className="[overflow-wrap:anywhere]">{failure.problem}</span></details>}
      </div>
    </Notice></div>}
    {!active && last?.outcome === "updated" && last.to === view.version && <p>Atualizado de {last.from} em {when(last.at)}</p>}
    {!active && !available && view.checkedAt && <p role="status">Nenhuma versão mais nova.</p>}
    {!installing && view.phase === "waiting" ? <div role="status" className="mt-4 grid gap-3">
      <b>Atualização pronta para instalar</b>
      {view.activity && <span>{activityText(view.activity) || "Nenhum pedido em andamento"}</span>}
      <span>O Primos fecha em todas as telas por um ou dois minutos.</span>
      <div className={rowActions}><Button variant="contained" color="primary" disabled={busy || locked}
        onClick={() => void run(() => request(endpoint + "/install", { method: "POST", body: "{}" }))}>Instalar agora</Button></div>
    </div> : active ? <div role="status" className="mt-4 grid gap-2">
      <b>{progress}</b>
      <progress className="h-3 w-full" max={100} value={measured ? view.percent : undefined} aria-label={installing ? "Instalando" : "Baixando"} />
      {(!installing || preparing) && <span>O Primos continua aberto.</span>}
    </div> : available && <div className="mt-4 grid gap-3">
      <b>Versão {available.version} disponível</b>
      {available.notes && <div className="whitespace-pre-line">{available.notes}</div>}
      <div className={rowActions}>{/* Not the first thing to do with a version that already failed here. */}
        <Button {...available.returned ? {} : { variant: "contained", color: "primary" }} disabled={busy || locked} onClick={() => setReview(true)}>Atualizar</Button></div>
    </div>}
    {review && available && <Modal aria-labelledby="update-primos" onCancel={() => setReview(false)}>
      <div className={reviewContent}>
        <Typography variant="h2" id="update-primos">Atualizar para {available.version}?</Typography>
        <Notice severity="warning">O Primos continua aberto enquanto baixa e prepara os arquivos. Depois fecha em todas as telas por um ou dois minutos.</Notice>
        {available.returned && <Notice severity="error">Esta versão já foi tentada neste computador e a anterior voltou.</Notice>}
        {open > 0 && <b>{open === 1 ? "1 pedido em andamento" : `${open} pedidos em andamento`}</b>}
        <span>Se a versão nova não iniciar, a atual volta com os dados de agora.</span>
        <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
          <Button type="button" onClick={() => setReview(false)}>Cancelar</Button>
          <Button type="button" variant="contained" color="primary" onClick={() => {
            setReview(false)
            void run(() => request(endpoint, { method: "POST", body: JSON.stringify({ version: available.version, again: available.returned || undefined }) }))
          }}>{available.returned ? "Tentar de novo" : "Atualizar agora"}</Button>
        </div>
      </div>
    </Modal>}
  </section>
}
