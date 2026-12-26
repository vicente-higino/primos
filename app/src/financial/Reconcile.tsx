import { useEffect, useEffectEvent, useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { request } from "../api"
import { dateLabel } from "../finance"
import FileButton from "../FileButton"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { metrics, rowActions, summaryClass } from "../styles"
import ReasonField from "../ReasonField"
import { ChoiceGroup, Empty, Field, FilterButton, FilterGroup, SelectField, Loading } from "../ui"
import { query, useCommand, useData, useFinance } from "./context"
import { drawerAccount } from "./model"
import { AccountChoice, CategorySelect, CenterSelect, Dialog, Loaded, More, Panel, ReasonForm, reais, shortDate, Submit, SupplierSelect } from "./parts"
import type { ColumnMap, ReconcileView, ReconciliationView, StatementLineView, StatementPreview, Suggestion } from "./reports"

/** Shows what the file says before anything is saved. The columns can be corrected here. */
function Import({ account, file, close }: { account: string; file: File; close: () => void }) {
  const { changed } = useFinance(), { online } = useLive(), [preview, setPreview] = useState<StatementPreview>(), [map, setMap] = useState<ColumnMap | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("")
  async function load(next: ColumnMap | null, save = false) {
    setBusy(true); setError("")
    try {
      const reply = await request<StatementPreview & { count?: number }>("/api/financial/statement?" + query({ account, name: file.name, map: next ? JSON.stringify(next) : undefined, save }), { method: "POST", body: file })
      if (save) { changed(`${reply.count} lançamentos importados.`); close() } else { setPreview(reply); setMap(reply.map) }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível ler o arquivo.") } finally { setBusy(false) }
  }
  const first = useEffectEvent(() => void load(null))
  useEffect(() => first(), [])
  const column = (label: string, key: "date" | "description" | "amount" | "credit" | "debit", optional = false) => map && <SelectField label={label} value={map[key] ?? ""} disabled={busy} onChange={e => { const value = e.target.value === "" ? null : Number(e.target.value), next = { ...map, [key]: value, ...(key === "amount" && value !== null ? { credit: null, debit: null } : {}) } as ColumnMap; setMap(next); if (next.amount !== null || (next.credit !== null && next.debit !== null)) void load(next) }}>
    {optional && <option value="">Não usar</option>}{preview!.columns.map((name, i) => <option key={i} value={i}>{name}</option>)}</SelectField>
  return <Dialog title="Importar extrato" busy={busy} close={close} wide>
    {!preview ? error ? <Notice severity="error">{error}</Notice> : <Loading>Lendo {file.name}…</Loading> : <>
      {preview.format === "csv" && (map ? <details open={!preview.total}><summary className={summaryClass}>Colunas do arquivo</summary><div className="grid gap-3 pb-3 sm:grid-cols-2">{column("Data", "date")}{column("Descrição", "description")}{column("Valor com sinal", "amount", true)}{map.amount === null && <>{column("Entradas", "credit", true)}{column("Saídas", "debit", true)}</>}</div></details>
        : <><p>Não reconheci as colunas. Indique cada uma.</p><Button className="justify-self-start" onClick={() => setMap({ date: 0, description: Math.min(1, preview.columns.length - 1), amount: preview.columns.length - 1, credit: null, debit: null, header: true })}>Escolher colunas</Button></>)}
      <div className={metrics}><span>Novos<strong>{preview.fresh}</strong></span><span>Já importados<strong>{preview.total - preview.fresh}</strong></span>{preview.from && <span>Período<strong>{dateLabel(preview.from)} a {dateLabel(preview.to!)}</strong></span>}{preview.closing !== null && <span>Saldo no banco<strong>{reais(preview.closing)}</strong></span>}</div>
      {preview.problems.length > 0 && <Notice severity="warning">{preview.problems.length} {preview.problems.length === 1 ? "linha não será importada" : "linhas não serão importadas"}: {preview.problems.slice(0, 5).map(p => `${p.line} (${p.reason})`).join(", ")}</Notice>}
      <ul className="m-0 max-h-[40dvh] list-none overflow-y-auto p-0" aria-label="Prévia do extrato" tabIndex={0}>{preview.lines.map((l, i) => <li key={i} className={`flex justify-between gap-3 border-0 border-t border-solid border-rule py-2 ${l.repeated ? "text-muted" : ""}`}><span className="min-w-0 [overflow-wrap:anywhere]">{shortDate(l.on)} · {l.description}{l.repeated && " · já importado"}</span><b className="whitespace-nowrap">{reais(l.amount)}</b></li>)}</ul>
      <form onSubmit={e => { e.preventDefault(); void load(map, true) }}><Submit error={error} busy={busy} disabled={!online || !preview.fresh || (preview.format === "csv" && !map)}>Importar {preview.fresh} {preview.fresh === 1 ? "lançamento" : "lançamentos"}</Submit></form></>}
  </Dialog>
}

function RecordLine({ line, account, close }: { line: StatementLineView; account: string; close: () => void }) {
  const { access } = useFinance(), { busy, blocked, error, send } = useCommand(), incoming = line.amount > 0, [as, setAs] = useState<"bill" | "transfer" | "ignore">("bill"), [description, setDescription] = useState(line.description), [category, setCategory] = useState(""), [center, setCenter] = useState(""), [supplier, setSupplier] = useState(""), [other, setOther] = useState(""), [reason, setReason] = useState("")
  return <Dialog title={reais(line.amount) + " · " + dateLabel(line.on)} busy={busy} close={close}><p>{line.description}</p><form className="grid gap-4" onSubmit={e => { e.preventDefault(); if (as === "ignore") void send("ignoreLine", { id: line.id, reason }, close, "Lançamento ignorado."); else void send("recordLine", { id: line.id, as: as === "transfer" ? { type: "transfer", account: other } : { type: "bill", description, supplierId: supplier ? Number(supplier) : null, party: "", categoryId: category, costCenterId: center || null } }, close, "Registrado e conciliado.") }}>
    <ChoiceGroup label="O que é" value={as} change={setAs} options={[["bill", incoming ? "Receita" : "Despesa", { disabled: !access["finance.pay"] }], ["transfer", "Transferência", { disabled: !access["finance.pay"] }], ["ignore", "Ignorar"]]} />
    {as === "bill" && <><Field label="Descrição" required value={description} input={{ maxLength: 160 }} onChange={e => setDescription(e.target.value)} /><CategorySelect income={incoming} value={category} change={setCategory} />{!incoming && <SupplierSelect value={supplier} change={setSupplier} />}<CenterSelect value={center} change={setCenter} /></>}
    {as === "transfer" && <AccountChoice label={incoming ? "Veio de" : "Foi para"} drawer={false} except={account} value={other} change={setOther} />}{as === "ignore" && <ReasonField reasons={["Lançamento repetido", "Já registrado", "Não é do restaurante"]} value={reason} change={setReason} />}
    <Submit error={error} busy={busy} disabled={blocked || (as === "bill" ? !category || !description.trim() : as === "transfer" ? !other : !reason.trim())}>{as === "ignore" ? "Ignorar lançamento" : "Registrar e conciliar"}</Submit></form></Dialog>
}

function Work({ account }: { account: string }) {
  const { data, failed, problem } = useData<ReconcileView>("reconcile?account=" + account), { busy, blocked, error, send } = useCommand(), [lines, setLines] = useState<number[]>([]), [refs, setRefs] = useState<string[]>([]), [note, setNote] = useState(""), [file, setFile] = useState<File>(), [recording, setRecording] = useState<StatementLineView>()
  const toggle = <T,>(list: T[], item: T) => list.includes(item) ? list.filter(x => x !== item) : [...list, item], clear = () => { setLines([]); setRefs([]); setNote("") }
  return <><Loaded what="extrato" data={data} failed={failed} problem={problem}>{view => {
    const chosen = view.lines.filter(l => lines.includes(l.id)), moves = view.movements.filter(m => refs.includes(m.ref)), bank = chosen.reduce((sum, l) => sum + l.amount, 0), own = moves.reduce((sum, m) => sum + m.amount, 0), difference = chosen.length ? bank - own : 0, sure = view.suggestions.filter(s => s.sure)
    const line = (id: number) => view.lines.find(l => l.id === id)!, move = (ref: string) => view.movements.find(m => m.ref === ref)!, tick = (s: Suggestion) => { setLines(s.lineIds); setRefs(s.refs) }
    const row = "flex min-h-14 cursor-pointer items-center gap-1 border-0 border-t border-solid border-rule py-1.5"
    return <div className="grid gap-4">
      <Panel title="Situação" action={account !== drawerAccount && <FileButton accept=".csv,.ofx,.txt" disabled={busy} pick={setFile}>Importar extrato</FileButton>}><div className={metrics}><span>Saldo registrado<strong>{view.balance === null ? "Sem saldo inicial" : reais(view.balance)}</strong></span><span>Conciliado<strong>{view.reconciled === null ? "—" : reais(view.reconciled)}</strong></span>{view.statement && <span className={view.statement.difference ? "text-danger" : "text-ok"}>Diferença para o banco em {dateLabel(view.statement.on)}<strong>{reais(view.statement.difference)}</strong></span>}</div></Panel>
      {view.suggestions.length > 0 && <Panel title={`Sugestões (${view.suggestions.length})`} action={sure.length > 1 && <Button variant="contained" color="primary" disabled={blocked} onClick={() => void send("matchMany", { account, pairs: sure.map(({ lineIds, refs }) => ({ lineIds, refs })) }, clear, "Conciliação registrada.")}>Confirmar {sure.length} com valor e data únicos</Button>}>
        <ul className="m-0 list-none p-0">{view.suggestions.slice(0, 30).map(s => <li key={s.lineIds.join() + s.refs.join()} className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-rule py-3"><div className="min-w-0 flex-[1_1_300px]">{s.lineIds.map(id => <div key={id}>Banco · {shortDate(line(id).on)} · {line(id).description} · <b>{reais(line(id).amount)}</b></div>)}{s.refs.map(ref => <div key={ref} className="text-muted">Primos · {shortDate(move(ref).on)} · {move(ref).description} · {reais(move(ref).amount)}</div>)}</div>
          <Button disabled={blocked} onClick={() => tick(s)}>Conferir</Button><Button disabled={blocked} variant={s.sure ? "contained" : "outlined"} color={s.sure ? "primary" : "inherit"} onClick={() => void send("match", { account, lineIds: s.lineIds, refs: s.refs, note: "" }, clear, "Conciliação registrada.")}>Confirmar</Button></li>)}</ul></Panel>}
      <div className="grid gap-4 min-[900px]:grid-cols-2">
        <Panel title={`Extrato do banco (${view.lines.length})`}>{view.lines.length ? <ul className="m-0 max-h-[60dvh] list-none overflow-y-auto p-0">{view.lines.map(l => <li key={l.id} className="flex items-center"><label className={row + " flex-1"}><Checkbox color="success" checked={lines.includes(l.id)} onChange={() => setLines(toggle(lines, l.id))} /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{l.description}<span className="block text-[.9rem] text-muted">{dateLabel(l.on)}</span></span><b className="whitespace-nowrap">{reais(l.amount)}</b></label><Button className="ml-2" aria-label={"Registrar ou ignorar " + l.description} onClick={() => setRecording(l)}>Registrar</Button></li>)}</ul> : <Empty>{account === drawerAccount ? "A gaveta é conferida na contagem do turno." : "Nada do extrato para conciliar."}</Empty>}</Panel>
        <Panel title={`No Primos (${view.movements.length})`}>{view.movements.length ? <ul className="m-0 max-h-[60dvh] list-none overflow-y-auto p-0">{view.movements.map(m => <li key={m.ref}><label className={row}><Checkbox color="success" checked={refs.includes(m.ref)} onChange={() => setRefs(toggle(refs, m.ref))} /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{m.description}<span className="block text-[.9rem] text-muted">{dateLabel(m.on)}</span></span><b className="whitespace-nowrap">{reais(m.amount)}</b></label></li>)}</ul> : <Empty>Tudo conferido.</Empty>}</Panel>
      </div>
      {view.more && <Notice severity="info">Lista longa: só os itens mais recentes aparecem.</Notice>}
      {(chosen.length > 0 || moves.length > 0) && <form className="sticky bottom-0 short:static grid gap-3 border-0 border-t-2 border-solid border-current bg-white p-4" onSubmit={e => { e.preventDefault(); void send("match", { account, lineIds: lines, refs, note }, clear, "Conciliação registrada.") }}>
        <div className={metrics}><span>Banco ({chosen.length})<strong>{reais(bank)}</strong></span><span>Primos ({moves.length})<strong>{reais(own)}</strong></span>{chosen.length > 0 && <span className={difference ? "text-danger" : "text-ok"}>Diferença<strong>{reais(difference)}</strong></span>}</div>
        {difference !== 0 && moves.length > 0 && <ReasonField label="Explique a diferença" reasons={["Tarifa do banco", "Juros ou multa", "Arredondamento"]} value={note} change={setNote} />}
        {error && <p role="alert" className="text-danger">{error}</p>}<div className={rowActions}><Button type="button" onClick={clear}>Limpar</Button><Button type="submit" variant="contained" color="primary" disabled={blocked || !moves.length || (difference !== 0 && !note.trim())}>{chosen.length ? "Conciliar" : "Marcar como conferido"}</Button></div></form>}
    </div> }}</Loaded>
    {file && <Import account={account} file={file} close={() => setFile(undefined)} />}{recording && <RecordLine line={recording} account={account} close={() => setRecording(undefined)} />}</>
}

function Past({ account }: { account: string }) {
  const [offset, setOffset] = useState(0), { data, failed, problem } = useData<{ rows: ReconciliationView[]; more: boolean; ignored: { id: number; on: string; amount: number; description: string; reason: string; by: string }[] }>("reconciliations?" + query({ account, offset })), { busy, blocked, error, send } = useCommand(), [undoing, setUndoing] = useState<number>()
  return <Panel title="Conciliações feitas"><Loaded what="conciliações" data={data} failed={failed} problem={problem}>{page => <>{page.rows.length ? <ul className="m-0 list-none p-0">{page.rows.map(r => <li key={r.id} className={`border-0 border-t border-solid border-rule py-3 ${r.undone ? "text-muted" : ""}`}><div className="flex flex-wrap justify-between gap-2"><b>#{r.id} · {new Date(r.at).toLocaleDateString("pt-BR")} · {r.account}</b><b>{reais(r.movements.reduce((sum, m) => sum + m.amount, 0))}</b></div>
      {r.lines.map((l, i) => <div key={i}>Banco · {l.description} · {reais(l.amount)}</div>)}{r.movements.map(m => <div key={m.ref} className="text-muted">Primos · {m.description} · {reais(m.amount)}{m.now !== m.amount && <b className="text-danger"> · agora {m.now === null ? "desfeito" : reais(m.now)}</b>}</div>)}<small className="block">{r.actor}{r.difference !== 0 && ` · diferença ${reais(r.difference)}`}{r.note && " · " + r.note}</small>
      {r.broken && <Notice severity="warning">Um registro mudou depois da conciliação. Desfaça e confira.</Notice>}{r.undone ? <small>Desfeita por {r.undone.by} · {r.undone.reason}</small> : undoing === r.id ? <ReasonForm reasons={["Conciliado por engano", "Lançamento errado"]} action="Desfazer" busy={busy} blocked={blocked} error={error} back={() => setUndoing(undefined)} send={reason => void send("unmatch", { id: r.id, reason }, () => setUndoing(undefined), "Conciliação desfeita.")} /> : <Button className="mt-2" onClick={() => setUndoing(r.id)}>Desfazer</Button>}</li>)}</ul> : <Empty>Nenhuma conciliação.</Empty>}<More offset={offset} more={page.more} step={50} change={setOffset} />
    {page.ignored.length > 0 && <details><summary className={summaryClass}>Ignorados do extrato ({page.ignored.length})</summary>{page.ignored.map(l => <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-rule py-2"><span>{dateLabel(l.on)} · {l.description} · {reais(l.amount)} · {l.reason} · {l.by}</span><Button disabled={blocked} onClick={() => void send("ignoreLine", { id: l.id, reason: null })}>Voltar para a lista</Button></div>)}</details>}</>}</Loaded></Panel>
}

export default function Reconcile() {
  const { lists, focus } = useFinance(), accounts = lists.accounts.filter(a => a.ready), [account, setAccount] = useState(focus.account ?? accounts.find(a => a.kind !== "drawer")?.id ?? accounts[0]?.id ?? ""), [view, setView] = useState<"open" | "done">("open")
  if (!accounts.some(a => a.kind !== "drawer")) return <Panel title="Conciliação"><Empty>Informe o saldo inicial de uma conta bancária em Contas.</Empty></Panel>
  return <div className="grid gap-4"><ChoiceGroup label="Conta" value={account} change={setAccount} maxButtons={6} options={accounts.map(a => [a.id, a.name] as const)} /><FilterGroup label="Conciliação"><FilterButton pressed={view === "open"} onClick={() => setView("open")}>A conciliar</FilterButton><FilterButton pressed={view === "done"} onClick={() => setView("done")}>Feitas</FilterButton></FilterGroup>
    {view === "open" ? <Work key={account} account={account} /> : <Past key={account} account={account} />}</div>
}

