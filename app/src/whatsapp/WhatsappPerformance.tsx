import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { shiftDay } from "../analysis"
import { request, saveFile } from "../api"
import { DataTable, Line } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { summaryClass } from "../styles"
import { ChoiceGroup, Empty, Loading } from "../ui"
import { useReport } from "../useReport"
import type { ExampleFile } from "./examples"
import { middle, replyLimits, sumFigures, sumMore, teamLimits, type DayFigures, type Performance } from "./model"
import WhatsappReview, { type ReviewDrafts } from "./WhatsappReview"

const periods = [["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]] as const
const count = new Intl.NumberFormat("pt-BR"), share = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 })
const usd = (micro: number, digits = micro > 0 && micro < 10_000 ? 4 : 2) => "US$ " + (micro / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })

const dayText = (day: string) => day.slice(8) + "/" + day.slice(5, 7)
const handed = (d: DayFigures) => Object.values(d.handoffs).reduce((sum, n) => sum + n, 0)
const minutes = (seconds: number) => seconds < 60 ? Math.round(seconds) + " s" : Math.round(seconds / 60) + " min"
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
const quick = replyLimits.indexOf(10) + 1

function Figure({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="grid min-w-0 grid-rows-subgrid row-span-3 gap-0.5 border-0 border-l border-solid border-rule px-3 first:border-0 first:pl-0 last:pr-0 max-[420px]:px-1.5">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="m-0 text-xl font-bold tabular-nums">{value}</dd>
    {detail && <dd className="m-0 text-sm text-muted">{detail}</dd>}
  </div>
}

function Breakdown({ title, children }: { title: string; children: ReactNode }) {
  return <details aria-label={title} className="min-w-0 border-0 border-t border-solid border-rule first:border-t-0">
    <summary className={summaryClass}>{title}</summary>
    <div className="pb-3">{children}</div>
  </details>
}

/** How each figure is counted, in the words of the screen (owner request, 2026-12-31). */
const rules: [string, string][] = [
  ["Conversas", "Contatos que escreveram, contados uma vez por dia."],
  ["Sem a equipe", "Pedidos em que ninguém da equipe assumiu, escreveu ou corrigiu nas 3 horas anteriores ou até um minuto depois. Aprovar uma resposta não conta como ajuda."],
  ["Resumos sem confirmação", "Conversas que receberam um resumo e, em 3 horas, não viraram pedido nem passaram à equipe. Não quer dizer venda perdida: o motivo não é conhecido."],
  ["Passagens à equipe", "Uma vez por conversa, dia e motivo. Quando alguém assume por conta própria, não conta."],
  ["Espera pela equipe", "Da passagem até a primeira ação da equipe: responder, também pelo celular, assumir, passar ou resolver."],
  ["Tempo de resposta", "Da última mensagem do cliente até a resposta sair. As que esperam aprovação não entram."],
  ["Perguntas por pedido", "Perguntas do atendente antes de cada pedido, sem contar o resumo."],
  ["Perguntas repetidas", "A mesma pergunta duas vezes seguidas, em até 30 minutos."],
  ["Corrigidos pela equipe", "Correções enviadas ou registradas pela equipe. Um erro apontado diretamente na conversa não é uma correção."],
  ["Cancelados depois", "Pedidos do WhatsApp cancelados no período, mesmo que tenham sido feitos antes."],
  ["Erros do atendente", "Só o que um gerente marcou como erro. Mudança do cliente e pergunta normal não entram."],
  ["Envios sem confirmação", "Mensagens que falharam ou ficaram sem resposta do WhatsApp."],
  ["Consultas à OpenAI", "Total de chamadas feitas no período. O custo é estimado pela tabela de preços. Para a média por conversa, dividimos o total pelas conversas do período."],
]

function movement(d: DayFigures) {
  const m = d.more
  return d.chats || d.orders || d.calls || d.microUsd || handed(d) || d.corrected || d.canceled || d.replies.some(Boolean)
    || (m && (m.unconfirmed || m.unsure || m.questions || m.repeated || m.untouched || m.teamWaits.some(Boolean)))
}

function Statistics({ days, sum }: { days: Performance["days"]; sum: DayFigures }) {
  const answers = sum.replies.reduce((a, b) => a + b, 0), fast = sum.replies.slice(0, quick).reduce((a, b) => a + b, 0)
  const more = sumMore(days), half = middle(sum.replies), took = more?.teamWaits.reduce((a, b) => a + b, 0) ?? 0, late = teamLimits.indexOf(5) + 1
  const counted = days.find(d => d.more)?.day, partial = counted && days.some(d => !d.more && movement(d)) ? "Desde " + dayText(counted) : ""
  const reasons = Object.entries(sum.handoffs).sort(([, a], [, b]) => b - a), used = days.filter(movement)
  return <section aria-label="Detalhes do período" className="min-w-0 rounded-lg border border-solid border-rule bg-white px-4">
    <Breakdown title="Qualidade e correções">
      <Line label="Corrigidos pela equipe" value={count.format(sum.corrected)} />
      <Line label="Cancelados depois" value={count.format(sum.canceled)} />
      {partial && <small>{partial}</small>}
      <Line label="Resumos sem confirmação" value={more ? count.format(more.unconfirmed) : "—"} />
      <Line label="Envios sem confirmação" value={more ? count.format(more.unsure) : "—"} />
    </Breakdown>
    <Breakdown title="Conversa e equipe">
      {answers > 0 && <>
        <Line label={count.format(answers) + (answers === 1 ? " resposta" : " respostas")} value={share.format(fast / answers) + " em até 10 s"} />
        {half !== null && <Line label="Metade das respostas" value={half < replyLimits.length ? "Em até " + replyLimits[half] + " s" : "Mais de " + replyLimits.at(-1) + " s"} />}
      </>}
      {partial && <small>{partial}</small>}
      <Line label="Tempo de resposta" value={more?.answers ? minutes(more.replySeconds / more.answers) + " em média" : "—"} />
      <Line label="Perguntas por pedido" value={more?.orders ? decimal.format(more.questions / more.orders) : "—"} />
      <Line label="Perguntas repetidas" value={more ? count.format(more.repeated) : "—"} />
      <Line label="Espera pela equipe" value={took ? minutes(more!.teamSeconds / took) + " em média" : "—"} />
      {more && took > 0 && <Line label={"Atendidas em até " + teamLimits[late - 1] + " min"} value={more.teamWaits.slice(0, late).reduce((a, b) => a + b, 0) + " de " + took} />}
      <Line label="Sem resposta da equipe" value={more ? count.format(more.untouched) : "—"} />
    </Breakdown>
    <Breakdown title="Por que passou à equipe">
      {reasons.length ? reasons.map(([reason, n]) => <Line key={reason} label={reason} value={count.format(n)} />) : "Nenhuma conversa passou à equipe neste período."}
    </Breakdown>
    <Breakdown title="OpenAI">
      <Line label="Custo estimado" value={usd(sum.microUsd)} />
      <Line label="Custo por pedido" value={sum.orders ? usd(sum.microUsd / sum.orders, 4) : "—"} />
      <Line label="Consultas à OpenAI" value={count.format(sum.calls)} />
      <Line label="Consultas por conversa" value={sum.chats ? decimal.format(sum.calls / sum.chats) : "—"} />
    </Breakdown>
    <Breakdown title="Por dia">
      {used.length ? <DataTable label="Desempenho por dia" columns={[{ title: "Dia" }, { title: "Conversas", end: true }, { title: "Pedidos", end: true }, { title: "Sem a equipe", end: true }, { title: "Passadas", end: true }, { title: "Corrigidos", end: true }, { title: "Cancelados", end: true }, { title: "OpenAI", end: true }]}
        rows={used.toReversed().map(d => ({ key: d.day, cells: [dayText(d.day), d.chats, d.orders, d.alone, handed(d), d.corrected, d.canceled, usd(d.microUsd)] }))} /> : "Nenhum dia com números registrados."}
    </Breakdown>
    <Breakdown title="Como cada número é contado">
      <dl className="m-0 grid gap-2">{rules.map(([name, how]) => <div key={name}><dt className="font-semibold">{name}</dt><dd className="m-0">{how}</dd></div>)}</dl>
    </Breakdown>
  </section>
}

function Examples({ total, fresh, done }: { total: number; fresh: number; done: () => void }) {
  const [failed, setFailed] = useState(false), [busy, setBusy] = useState(false)
  async function save(only = "") {
    setFailed(false); setBusy(true)
    try {
      const file = await request<ExampleFile>("/api/whatsapp/examples" + only), taken = file.examples.map(e => e.id)
      saveFile(URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" })), `whatsapp-learned-${new Date().toLocaleDateString("sv")}.json`)
      // Without this answer they only come again next time.
      if (taken.length) await request("/api/whatsapp/examples", { method: "POST", body: JSON.stringify({ taken }) }).then(done, () => {})
    }
    catch { setFailed(true) }
    finally { setBusy(false) }
  }
  return <div className="flex flex-wrap items-center gap-3">
    {fresh > 0 && <Button variant="outlined" disabled={busy} onClick={() => save("?only=new")}>{busy ? "Baixando…" : "Baixar novos"}</Button>}
    <Button disabled={busy} onClick={() => save()}>Baixar todos</Button>
    <span className="text-sm text-muted">Exemplos de todos os períodos · {fresh ? count.format(fresh) + (fresh === 1 ? " novo" : " novos") : "nenhum novo"} de {count.format(total)}</span>
    {failed && <Notice severity="error">Não foi possível baixar os exemplos. Tente de novo.</Notice>}
  </div>
}

export default function WhatsappPerformance({ open }: { open: (chatId: number) => void }) {
  const { orders, online } = useLive(), [days, setDays] = useState<"7" | "30" | "90">("7"), [refresh, setRefresh] = useState(0)
  const [drafts] = useState<ReviewDrafts>(() => new Map())
  const { data, current, failed } = useReport<Performance>("/api/whatsapp/performance?days=" + days, true, refresh, orders)
  const report = current ? data : undefined, today = report?.days.at(-1)?.day, sum = report && sumFigures(report.days)
  const retry = () => setRefresh(n => n + 1)
  return <div className="mx-auto grid max-w-5xl gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="m-0 text-xl font-bold">Desempenho</h2>
        {today && <span className="text-sm text-muted">{dayText(shiftDay(today, 1 - Number(days)))} a {dayText(today)}</span>}
      </div>
      <ChoiceGroup label="Período" compact className="w-full min-[540px]:w-80 [&>span]:sr-only" options={periods} value={days} change={setDays} />
    </div>
    {failed && <Notice severity="error" action={<Button onClick={retry}>Tentar de novo</Button>}>{report ? "Não foi possível atualizar. Os dados podem estar desatualizados." : "Não foi possível consultar o período escolhido."}</Notice>}
    {!report && !failed && (online ? <Loading>Carregando desempenho…</Loading> : <Empty>Aguarde a conexão.</Empty>)}
    {report && sum && <>
      {!report.corrections.length && !report.days.some(movement) ? <Empty>Sem movimento neste período.</Empty> : <>
        <dl aria-label="Resumo do período" className="m-0 grid grid-cols-[1fr_1.2fr_1fr] py-1">
          <Figure label="Pedidos" value={count.format(sum.orders)} detail={count.format(sum.chats) + (sum.chats === 1 ? " conversa" : " conversas")} />
          <Figure label="Sem a equipe" value={sum.orders ? share.format(sum.alone / sum.orders) : "—"} detail={sum.orders ? count.format(sum.alone) + " de " + count.format(sum.orders) : undefined} />
          <Figure label="Passagens à equipe" value={count.format(handed(sum))} />
        </dl>
        <WhatsappReview rows={report.corrections} drafts={drafts} open={open} done={retry} />
        <Statistics days={report.days} sum={sum} />
      </>}
      {report.examples > 0 && <Examples total={report.examples} fresh={report.fresh} done={retry} />}
    </>}
  </div>
}
