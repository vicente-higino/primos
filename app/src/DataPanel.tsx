import { useEffect, useId, useRef, useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { download, request, signInAfterRestore } from "./api"
import { exportNames, exportsList, type BackupCopy, type BackupKind, type BackupsView, type CustomerImport, type ExportName, type RestorePreview } from "./backups"
import { financialDate, validPeriod } from "./finance"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { managementPanel, managementRow, reviewContent, rowActions, stack } from "./styles"
import { ChoiceGroup, Field, Modal } from "./ui"

const endpoint = "/api/data"
const kinds: Record<BackupKind, string> = { automatic: "Automática", manual: "Manual", update: "Antes de atualizar", safety: "Antes de restaurar", imported: "Importada" }
const periods = [["today", "Hoje"], ["month", "Este mês"], ["year", "12 meses"], ["custom", "Escolher datas"]] as const
type Period = typeof periods[number][0]
const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const count = (value: number) => value.toLocaleString("pt-BR")
const size = (bytes: number) => (bytes / 1_048_576).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " MB"
const reason = (error: unknown) => error instanceof Error ? error.message : "Não foi possível concluir."
const shown = 5

type Result = { ok: boolean; text: string }
function useAction() {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result>()
  async function run(action: () => Promise<string | void>) {
    if (busy) return
    setBusy(true)
    setResult(undefined)
    try {
      const text = await action()
      if (text) setResult({ ok: true, text })
    } catch (error) { setResult({ ok: false, text: reason(error) }) }
    finally { setBusy(false) }
  }
  return { busy, run, notice: result && <Notice severity={result.ok ? "success" : "error"}>{result.text}</Notice> }
}

/** A button that opens the file picker. The input stays out of the tab order; the button is the control. */
function FileButton({ children, accept, disabled, pick }: { children: string; accept: string; disabled: boolean; pick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  return <>
    <input ref={input} id={id} type="file" accept={accept} hidden aria-label={children} onChange={event => {
      const file = event.target.files?.[0]
      // Picking the same file again must fire another change.
      event.target.value = ""
      if (file) pick(file)
    }} />
    <Button type="button" disabled={disabled} onClick={() => input.current?.click()}>{children}</Button>
  </>
}

function RestoreDialog({ copy, preview, close }: { copy: BackupCopy; preview: RestorePreview; close: () => void }) {
  const { busy, run, notice } = useAction()
  const restore = () => run(async () => {
    await request(endpoint + "/restore", { method: "POST", body: JSON.stringify({ name: copy.name }) })
    signInAfterRestore()
  })
  const figures = [["Pedidos", "orders"], ["Clientes", "customers"]] as const
  return <Modal aria-labelledby="restore-data" onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    <div className={reviewContent}>
      <Typography variant="h2" id="restore-data">Restaurar cópia de {when(copy.createdAt)}?</Typography>
      <table className="w-full border-collapse tabular-nums [&_td]:py-2 [&_td]:text-right [&_th]:py-2 [&_tr]:border-0 [&_tr]:border-b [&_tr]:border-solid [&_tr]:border-rule">
        <thead><tr><td /><th scope="col" className="text-right">Agora</th><th scope="col" className="text-right">Na cópia</th></tr></thead>
        <tbody>{figures.map(([label, key]) => <tr key={key}>
          <th scope="row" className="text-left font-normal">{label}</th><td>{count(preview.current[key])}</td><td><b>{count(preview.copy[key])}</b></td>
        </tr>)}</tbody>
      </table>
      <div><b>Contas na cópia</b><div>{preview.copy.logins.join(", ") || "Nenhuma"}</div></div>
      <Notice severity="warning">Todos os dados atuais serão substituídos. Contas e senhas voltam às da cópia e todos precisam entrar de novo.</Notice>
      <span>Os dados atuais são salvos antes em uma nova cópia.</span>
      {notice}
      {busy && <p role="status">Restaurando. Não feche o Primos.</p>}
      <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
        <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
        <Button type="button" variant="contained" color="error" disabled={busy} onClick={() => void restore()}>Substituir os dados</Button>
      </div>
    </div>
  </Modal>
}

function Copies({ view, locked, update }: { view: BackupsView; locked: boolean; update: (view: BackupsView) => void }) {
  const { busy, run, notice } = useAction()
  const [all, setAll] = useState(false)
  const [restoring, setRestoring] = useState<{ copy: BackupCopy; preview: RestorePreview }>()
  const off = locked || busy
  const review = async (name: string, copies: BackupCopy[]) => {
    const preview = await request<RestorePreview>(endpoint + "/restore?" + new URLSearchParams({ name }))
    setRestoring({ copy: copies.find(copy => copy.name === name)!, preview })
  }
  const upload = (file: File) => void run(async () => {
    const result = await request<BackupsView & { name: string }>(endpoint + "/backup/import", { method: "POST", body: file })
    update(result)
    await review(result.name, result.copies)
  })
  return <section aria-label="Cópias de segurança" className={managementPanel}>
    <div className={stack}>
      <Typography variant="h2">Cópias de segurança</Typography>
      {view.dailyFailed && <Notice severity="error">A cópia automática falhou.</Notice>}
      <div className={rowActions}>
        <Button type="button" variant="contained" color="primary" disabled={off} onClick={() => void run(async () => {
          update(await request<BackupsView>(endpoint + "/backup", { method: "POST" }))
          return "Cópia salva."
        })}>{busy ? "Aguarde…" : "Salvar cópia agora"}</Button>
        <FileButton accept=".dump" disabled={off} pick={upload}>Importar cópia</FileButton>
      </div>
      {notice}
      <div>
        <div className={managementRow}><span>Cópia automática</span><b>{view.daily ? "Todos os dias" : "Desligada na demonstração"}</b></div>
        {!view.copies.length && <div className={managementRow} role="status">Nenhuma cópia salva.</div>}
        {view.copies.slice(0, all ? undefined : shown).map(copy => <div key={copy.name} className={managementRow}>
          <div><b>{when(copy.createdAt)}</b><small>{kinds[copy.kind]} · {size(copy.size)}</small></div>
          <div className={rowActions}>
            <Button type="button" disabled={off} aria-label={"Baixar cópia de " + when(copy.createdAt)}
              onClick={() => void run(() => download(endpoint + "/backup/file?" + new URLSearchParams({ name: copy.name }), copy.name))}>Baixar</Button>
            <Button type="button" color="error" disabled={off} aria-label={"Restaurar cópia de " + when(copy.createdAt)}
              onClick={() => void run(() => review(copy.name, view.copies))}>Restaurar</Button>
          </div>
        </div>)}
      </div>
      {!all && view.copies.length > shown && <Button type="button" onClick={() => setAll(true)}>Mostrar todas ({view.copies.length})</Button>}
    </div>
    {restoring && <RestoreDialog {...restoring} close={() => setRestoring(undefined)} />}
  </section>
}

function Exports({ locked }: { locked: boolean }) {
  const { clock } = useLive()
  const { busy, run, notice } = useAction()
  const today = financialDate(clock)
  const [period, setPeriod] = useState<Period>("month")
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const from = period === "custom" ? start : period === "month" ? today.slice(0, 8) + "01"
    : period === "year" ? new Date(Date.parse(today) - 364 * 86_400_000).toISOString().slice(0, 10) : today
  const to = period === "custom" ? end : today
  const valid = validPeriod(from, to, today)
  const row = (name: ExportName) => {
    const { label, period: dated } = exportsList[name]
    return <div key={name} className={managementRow}>
      <b>{label}</b>
      <Button type="button" disabled={locked || busy || (dated && !valid)} aria-label={"Baixar CSV de " + label}
        onClick={() => void run(() => download(endpoint + "/export?" + new URLSearchParams(dated ? { name, from, to } : { name, from: today, to: today }),
          `primos-${label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()}-${dated ? from + "-" + to : today}.csv`))}>Baixar CSV</Button>
    </div>
  }
  return <section aria-label="Exportar planilhas" className={managementPanel}>
    <div className={stack}>
      <Typography variant="h2">Exportar planilhas</Typography>
      <ChoiceGroup label="Período de pedidos e recebimentos" options={periods} value={period} change={setPeriod} />
      {period === "custom" && <div className="grid gap-3 min-[661px]:grid-cols-2">
        <Field label="De" type="date" value={start} error={!valid} input={{ max: today }} onChange={event => setStart(event.target.value)} />
        <Field label="Até" type="date" value={end} error={!valid} input={{ max: today }} onChange={event => setEnd(event.target.value)}
          hint={valid ? undefined : "Escolha até 366 dias, sem datas futuras."} />
      </div>}
      {notice}
      <div>{exportNames.map(row)}</div>
    </div>
  </section>
}

function Customers({ locked }: { locked: boolean }) {
  const { busy, run, notice } = useAction()
  const [review, setReview] = useState<{ file: File; found: CustomerImport }>()
  const send = (file: File, save: boolean) =>
    request<CustomerImport>(endpoint + "/customers" + (save ? "?save=1" : ""), { method: "POST", body: file })
  return <section aria-label="Importar clientes" className={managementPanel}>
    <div className={stack}>
      <Typography variant="h2">Importar clientes</Typography>
      <div className={managementRow}><span>Colunas do CSV</span><b>Nome; Telefone; Endereço; Referência</b></div>
      {!review && notice}
      <div className={rowActions}>
        <FileButton accept=".csv,text/csv" disabled={locked || busy}
          pick={file => void run(async () => setReview({ file, found: await send(file, false) }))}>Escolher arquivo CSV</FileButton>
      </div>
    </div>
    {review && <Modal aria-labelledby="import-customers" onCancel={event => { if (busy) event.preventDefault(); else setReview(undefined) }}>
      <div className={reviewContent}>
        <Typography variant="h2" id="import-customers">Importar clientes</Typography>
        <span>{review.file.name}</span>
        <div>
          <div className={managementRow}><span>Novos</span><b>{count(review.found.added)}</b></div>
          <div className={managementRow}><span>Já cadastrados, sem alteração</span><b>{count(review.found.existing)}</b></div>
          <div className={managementRow}><span>Linhas com problema, fora da importação</span><b>{count(review.found.problems.length)}</b></div>
        </div>
        {review.found.problems.length > 0 && <ul className="m-0 grid max-h-48 list-none gap-2 overflow-y-auto p-0" tabIndex={0} aria-label="Linhas com problema">
          {review.found.problems.slice(0, 100).map((problem, index) => <li key={index}>Linha {problem.line} · {problem.reason}</li>)}
          {review.found.problems.length > 100 && <li>Mais {count(review.found.problems.length - 100)}</li>}
        </ul>}
        {notice}
        <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
          <Button type="button" disabled={busy} onClick={() => setReview(undefined)}>Cancelar</Button>
          <Button type="button" variant="contained" color="primary" disabled={busy || locked || !review.found.added} onClick={() => void run(async () => {
            const { added } = await send(review.file, true)
            setReview(undefined)
            return `${count(added)} ${added === 1 ? "cliente importado" : "clientes importados"}.`
          })}>{busy ? "Aguarde…" : `Importar ${count(review.found.added)}`}</Button>
        </div>
      </div>
    </Modal>}
  </section>
}

export default function DataPanel({ online, refresh }: { online: boolean; refresh: number }) {
  const [view, setView] = useState<BackupsView>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    request<BackupsView>(endpoint, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setView(result)
      setFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [online, refresh])
  const locked = !online || !view?.local
  return <div className="grid max-w-[720px] grid-cols-[minmax(0,1fr)] gap-5">
    {failed && <Notice severity="error">Falha ao carregar as cópias. Toque em Atualizar painel.</Notice>}
    {!view && !failed && online && <p role="status">Carregando dados…</p>}
    {view && <>
      {!view.local && <Notice severity="warning">Use os dados no computador do servidor.</Notice>}
      <Copies view={view} locked={locked} update={setView} />
      <Exports locked={locked} />
      <Customers locked={locked} />
    </>}
  </div>
}
