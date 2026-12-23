import { useEffect, useState } from "react"
import Button from "@mui/material/Button"
import { request } from "./api"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { actionLine, reviewContent, stack } from "./styles"
import { Modal, Loading } from "./ui"

type Usage = {
  month: string; enabled: boolean; limit: number; analyses: number; microUsd: number
  audioSeconds: number; inputTokens: number; outputTokens: number
}
type Review = {
  id: number; createdAt: string; customer?: string; outcome: string; actor: string
  text?: string; summary?: string; voice: boolean; reason?: string; paused?: string; appliedBy?: string; editedBy?: string; microUsd: number
}
type Page = { events: Review[]; more: boolean }
const labels: Record<string, string> = {
  suggest: "Sugestão", clarify: "Pediu detalhes", checkout: "Finalização", paused: "Pausa",
}
const usd = (micro: number) => "US$ " + (micro / 1e6).toLocaleString("pt-BR", {
  minimumFractionDigits: 2, maximumFractionDigits: 6,
})
const when = (time: string) => new Date(time).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short",
})
const endpoint = "/api/settings/ai/"

function Reviews({ local }: { local: boolean }) {
  const [page, show] = useState<Page>()
  const [busy, lock] = useState(false)
  const [error, fail] = useState(false)
  const [removing, select] = useState<Review>()
  async function load(before?: number, remove?: number) {
    lock(true)
    fail(false)
    try {
      if (remove) {
        await request(endpoint + "reviews/remove", { method: "POST", body: JSON.stringify({ id: remove }) })
        select(undefined)
        show(undefined)
      }
      const result = await request<Page>(endpoint + "reviews" + (before ? "?before=" + before : ""))
      show(before && page ? { ...result, events: [...page.events, ...result.events] } : result)
    } catch { fail(true) }
    finally { lock(false) }
  }
  return <div className={stack}>
    <Button variant="outlined" disabled={busy} onClick={() => page ? show(undefined) : void load()}>
      {page ? "Fechar revisões" : "Revisar conversas"}
    </Button>
    {error && !removing && <Notice severity="error">Não foi possível atualizar as revisões.</Notice>}
    {page && <>
      <strong>Últimos 30 dias · horário de Brasília</strong>
      {!page.events.length && <span>Nenhuma revisão disponível.</span>}
      {page.events.map(event => <details key={event.id} className="border-t border-rule">
        <summary className="min-h-12 cursor-pointer py-3">
          <strong>{event.customer ?? "Mensagem indisponível"} · {labels[event.outcome]}</strong>
          <small>{when(event.createdAt)} · {usd(event.microUsd)}
            {event.editedBy ? " · Revisada pela equipe" : event.appliedBy ? " · Aplicada" : ""}</small>
        </summary>
        <div className="grid gap-2 pb-3">
          {event.text && <blockquote className="whitespace-pre-wrap rounded-lg bg-canvas p-3">
            {event.voice && <strong className="block">Transcrição fictícia</strong>}{event.text}
          </blockquote>}
          {event.summary && <span className="whitespace-pre-wrap">{event.summary}</span>}
          <span>Operador · {event.actor}</span>
          {event.reason && <span>Motivo · {event.reason}</span>}
          {event.appliedBy && <span>Aplicada ao rascunho por {event.appliedBy}</span>}
          {event.editedBy && <span>Itens alterados ou rascunho descartado por {event.editedBy}</span>}
          {event.paused && <span>Pausa atual · {event.paused}</span>}
          {local && <Button color="error" disabled={busy} onClick={() => select(event)}>Remover revisão</Button>}
        </div>
      </details>)}
      {page.more && <Button disabled={busy} onClick={() => load(page.events.at(-1)?.id)}>Ver anteriores</Button>}
      <small>A remoção afeta só a revisão. A conversa e os totais continuam no sistema.</small>
    </>}
    {removing && <Modal aria-labelledby="remove-ai-review" onCancel={() => select(undefined)}>
      <div className={reviewContent}>
        <h2 id="remove-ai-review">Remover revisão de {when(removing.createdAt)}?</h2>
        <p>A conversa e a estimativa mensal serão preservadas.</p>
        {error && <Notice severity="error">Não foi possível remover a revisão.</Notice>}
        <div className={actionLine}>
          <Button disabled={busy} onClick={() => select(undefined)}>Cancelar</Button>
          <Button variant="contained" color="error" disabled={busy}
            onClick={() => load(undefined, removing.id)}>Confirmar remoção</Button>
        </div>
      </div>
    </Modal>}
  </div>
}

export default function AiDashboard({ local, refresh, disable, locked }: {
  local: boolean; refresh: object; disable: () => void; locked: boolean
}) {
  const { staff, station, online } = useLive()
  const [usage, set] = useState<Usage>()
  const [failed, fail] = useState(false)
  const [revision, reload] = useState(0)
  const review = !station && staff?.permissions.includes("messaging.view") && staff.permissions.includes("orders.view")
  useEffect(() => {
    if (!online) return
    const abort = new AbortController()
    request<Usage>(endpoint + "usage", { signal: abort.signal }).then(data => {
      if (!abort.signal.aborted) { set(data); fail(false) }
    }).catch(() => { if (!abort.signal.aborted) fail(true) })
    return () => abort.abort()
  }, [online, revision, refresh])
  const ratio = usage?.limit ? usage.microUsd / usage.limit : 0
  const audio = (usage?.audioSeconds ?? 0) * 75
  return <div className="mt-4 grid min-w-0 gap-3 border-t border-rule pt-4">
    <div className={actionLine}>
      <strong>Consumo estimado · {usage?.month}</strong>
      <Button disabled={!online} onClick={() => reload(n => n + 1)}>Atualizar consumo</Button>
    </div>
    {failed && <Notice severity="error">Não foi possível atualizar o consumo.</Notice>}
    {!usage && !failed && online && <Loading row>Consultando o consumo…</Loading>}
    {usage && <>
      <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
        <strong className="text-xl">{usd(usage.microUsd)} de {usd(usage.limit)}</strong>
        {!!usage.limit && <span>{ratio > 0 && ratio < 0.01 ? "Menos de 1" : Math.floor(ratio * 100)}% usado</span>}
      </div>
      {!!usage.limit && <progress className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-chip [&::-webkit-progress-value]:bg-ok [&::-moz-progress-bar]:bg-ok" aria-label="Uso do limite mensal"
        max={usage.limit} value={Math.min(usage.limit, usage.microUsd)} />}
      {ratio >= 0.8 && <Notice severity="warning">{ratio >= 1 ? "Limite mensal atingido." :
        "Atenção · " + Math.floor(ratio * 100) + "% do limite mensal."}</Notice>}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 tabular-nums [&_dd]:text-right">
        <dt>Análises</dt><dd>{usage.analyses}</dd>
        <dt>Tokens de entrada / saída</dt><dd>{usage.inputTokens} / {usage.outputTokens}</dd>
        <dt>Texto</dt><dd>{usd(usage.microUsd - audio)}</dd>
        <dt>Áudio · {Math.floor(usage.audioSeconds / 60)} min {usage.audioSeconds % 60} s</dt><dd>{usd(audio)}</dd>
      </dl>
      <small>Simulação sem cobrança. Sem dados faturados de tokens ou minutos. WhatsApp, Action Connect e câmbio ficam fora da estimativa.</small>
      {usage.enabled ? local && <Button disabled={locked} onClick={disable}>Desligar assistência agora</Button>
        : <strong>Assistência desligada</strong>}
    </>}
    {online && review && <Reviews key={revision} local={local} />}
  </div>
}
