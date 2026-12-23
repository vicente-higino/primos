import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { ApiError, download, request } from "../api"
import { toCsv } from "../csv"
import FileButton from "../FileButton"
import { DataTable, Line, Panel } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { checkLabel, formRow, rowActions, summaryClass } from "../styles"
import { ChoiceGroup, SelectField, Loading } from "../ui"
import { query, useCrm } from "./context"
import { plural } from "./customerParts"
import { channelList, channels, type Channel } from "./model"
import { sheetFields, type SheetField, type SheetMap, type SheetPreview } from "./sheets"

const names = Object.entries(sheetFields) as [SheetField, string][]
function saveRejected(preview: SheetPreview) {
  const url = URL.createObjectURL(new Blob([toCsv([[...preview.header, "Motivo"], ...preview.problems.map(p => [...preview.header.map((_, i) => p.cells[i] ?? ""), p.reason])])], { type: "text/csv" }))
  Object.assign(document.createElement("a"), { href: url, download: "clientes-recusados.csv" }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function Import() {
  const { changed } = useCrm(), { online } = useLive()
  const [file, setFile] = useState<File>(), [preview, setPreview] = useState<SheetPreview>(), [fill, setFill] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false)
  async function send(book: File, map: SheetMap | null, filling: boolean, save = false) {
    setBusy(true)
    setError("")
    try {
      const reply = await request<SheetPreview>("/api/crm/sheet?" + query({ map: map ? JSON.stringify(map) : undefined, fill: filling ? 1 : undefined, save: save ? 1 : undefined }), { method: "POST", body: book })
      setPreview(reply)
      setDone(save)
      if (save) changed("Planilha importada.")
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : "Sem resposta do servidor. Confira a prévia antes de importar de novo.") } finally { setBusy(false) }
  }
  const setColumn = (field: SheetField, value: string) => {
    const map = { ...preview!.map }
    if (value) map[field] = Number(value)
    else delete map[field]
    void send(file!, map, fill)
  }
  return <Panel title="Importar clientes" action={<FileButton accept=".csv,.xlsx" disabled={busy || !online} pick={book => { setFile(book); setPreview(undefined); void send(book, null, fill) }}>{preview ? "Escolher outra planilha" : "Escolher planilha"}</FileButton>}>
    {error && <p role="alert" className="text-danger!">{error}</p>}
    {busy && <Loading row>Lendo a planilha…</Loading>}
    {preview && file && <div className="grid gap-4" aria-busy={busy}>
      <b>{file.name} · {plural(preview.rows, "linha", "linhas")}</b>
      {!done && <fieldset disabled={busy} className="m-0 grid min-w-0 gap-3 border-0 p-0"><legend className="mb-2 font-semibold">Colunas</legend><div className={formRow}>{names.map(([field, label]) => <SelectField key={field} label={label} required={field === "name" || field === "phone"} value={preview.map[field] === undefined ? "" : String(preview.map[field])} onChange={e => setColumn(field, String(e.target.value))}>
        <option value="">Não importar</option>{preview.header.map((title, i) => <option key={i} value={i}>{title || `Coluna ${i + 1}`}</option>)}</SelectField>)}</div></fieldset>}
      {!preview.ready ? <Notice severity="warning">Escolha as colunas de nome e telefone.</Notice> : <>
        <div role="status"><Line label={done ? "Clientes cadastrados" : "Clientes novos"} value={preview.added} strong /><Line label={fill ? "Já cadastrados, com dados a completar" : "Já cadastrados com dados a mais, sem alteração"} value={preview.filled} /><Line label="Já cadastrados, sem mudança" value={preview.unchanged} /><Line label="Linhas recusadas" value={preview.problems.length} tone={preview.problems.length ? "text-danger" : ""} /></div>
        {!done && preview.filled > 0 && <label className={checkLabel}><Checkbox color="success" checked={fill} disabled={busy} onChange={e => { setFill(e.target.checked); void send(file, preview.map, e.target.checked) }} />Completar campos vazios de quem já tem cadastro</label>}
        {preview.conflicts.length > 0 && <details><summary className={summaryClass}>{plural(preview.conflicts.length, "cliente com dado diferente", "clientes com dados diferentes")} · fica o que já está salvo</summary><DataTable label="Dados diferentes" columns={[{ title: "Cliente" }, { title: "Linha" }, { title: "Diferença" }]} rows={preview.conflicts.slice(0, 100).map(c => ({ key: c.line, cells: [c.name, c.line, c.fields.join(", ")] }))} /></details>}
        {preview.problems.length > 0 && <><DataTable label="Linhas recusadas" columns={[{ title: "Linha" }, { title: "Motivo" }]} rows={preview.problems.slice(0, 20).map(p => ({ key: p.line, cells: [`Linha ${p.line}`, p.reason] }))} /><Button className="justify-self-start" onClick={() => saveRejected(preview)}>Baixar linhas recusadas</Button></>}
        {done ? <Button className="justify-self-start" onClick={() => { setPreview(undefined); setDone(false) }}>Concluir</Button> : <div className={rowActions}><Button variant="contained" color="primary" disabled={busy || !online || !(preview.added || (fill && preview.filled))} onClick={() => void send(file, preview.map, fill, true)}>Importar</Button></div>}
      </>}
    </div>}
  </Panel>
}

function Export() {
  const { lists } = useCrm(), [segment, setSegment] = useState("all"), [allowed, setAllowed] = useState("all"), [format, setFormat] = useState<"xlsx" | "csv">("xlsx"), [error, setError] = useState("")
  return <Panel title="Exportar clientes"><div className="grid gap-4">
    <ChoiceGroup label="Clientes" maxButtons={6} value={segment} change={setSegment} options={[["all", "Todos"], ...lists.segments.map(s => [String(s.id), s.name] as const)]} />
    <SelectField label="Só quem permitiu" value={allowed} onChange={e => setAllowed(String(e.target.value))}><option value="all">Sem filtro</option>{channelList.map((c: Channel) => <option key={c} value={c}>{channels[c]}</option>)}</SelectField>
    <ChoiceGroup label="Formato" value={format} change={setFormat} options={[["xlsx", "Excel"], ["csv", "CSV"]]} />
    {error && <p role="alert" className="text-danger!">{error}</p>}
    <div className={rowActions}><Button variant="contained" color="primary" onClick={() => { setError(""); void download("/api/crm/export/customers?" + query({ format, segment: segment === "all" ? undefined : segment, channel: allowed === "all" ? undefined : allowed }), "clientes." + format).catch(() => setError("Não foi possível exportar.")) }}>Baixar planilha</Button></div>
  </div></Panel>
}
export default function SheetImport() {
  return <div className="grid gap-4"><Import /><Export /></div>
}
