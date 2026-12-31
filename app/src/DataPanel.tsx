import { useEffect, useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { download, request, signInAfterRestore } from "./api"
import { rehearsalLabels, encryptedMark, exportNames, exportsList, hourlyKept, importParts, outsidePassword, partNames, type BackupCopy, type BackupKind, type BackupSchedule, type BackupsView, type CustomerImport, type ExportName, type ImportPart, type OutsideTest, type PartsPreview, type RestorePreview } from "./backups"
import { financialDate, validPeriod } from "./finance"
import FileButton from "./FileButton"
import { backupWarnings } from "./health"
import { useLive } from "./live"
import { Notice } from "./Shell"
import { managementPanel, managementRow, reviewContent, rowActions, stack } from "./styles"
import { ChoiceGroup, Field, FilterButton, FilterGroup, Modal, Loading } from "./ui"
import UpdatePanel from "./UpdatePanel"

const endpoint = "/api/data"
const kinds: Record<BackupKind, string> = { automatic: "Diária", hourly: "Por hora", manual: "Manual", update: "Antes de atualizar", safety: "Antes de restaurar", imported: "Importada" }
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
  return { busy, run, failed: result?.ok === false, notice: result && <Notice severity={result.ok ? "success" : "error"}>{result.text}</Notice> }
}

/** Chooses parts of the copy to import. Each choice shows what it would change here. */
function PartsChoice({ preview, chosen, toggle, disabled }: { preview: PartsPreview; chosen: ImportPart[]; toggle: (part: ImportPart) => void; disabled: boolean }) {
  const usable = (part: ImportPart) => preview[part].changed
  return <>
    <FilterGroup label="Partes da cópia" className="[&>button]:flex-[1_1_140px]">
      {partNames.map(part => <FilterButton key={part} type="button" pressed={chosen.includes(part)} disabled={disabled || !usable(part)}
        className="flex-col gap-0 leading-tight normal-case" onClick={() => toggle(part)}>
        <span>{importParts[part].label}</span>
        <small className="font-normal text-inherit!">{preview[part].problem ? "Não disponível" : !preview[part].copy ? "Vazio na cópia" : !usable(part) ? "Sem mudanças"
          : `${count(preview[part].current)} agora · ${count(preview[part].copy)} na cópia`}</small>
      </FilterButton>)}
    </FilterGroup>
    {partNames.map(part => preview[part].problem && <Notice key={part} severity="error"><b>{importParts[part].label}:</b> {preview[part].problem}</Notice>)}
    {partNames.filter(part => chosen.includes(part)).map(part => <section key={part} aria-label={importParts[part].label}>
      <b className="mb-2 block">{importParts[part].label}</b>
      {preview[part].lines.map(({ label, value }) => <div key={label} className={managementRow}><span>{label}</span><b>{value}</b></div>)}
    </section>)}
  </>
}

const scopes = [["all", "Tudo"], ["parts", "Escolher partes"]] as const

function RestoreDialog({ copy, preview, remote, close, imported }: { remote: boolean; copy: BackupCopy; preview: RestorePreview; close: () => void; imported: (view: BackupsView, parts: ImportPart[]) => void }) {
  const { busy, run, notice } = useAction()
  const [scope, setScope] = useState<typeof scopes[number][0]>("all")
  const [singleServer, setSingleServer] = useState(false)
  const fromFile = copy.kind === "imported"
  const [parts, setParts] = useState<PartsPreview>()
  const [chosen, setChosen] = useState<ImportPart[]>([])
  const read = () => run(async () => setParts(await request<PartsPreview>(endpoint + "/parts?" + new URLSearchParams({ name: copy.name }))))
  const restore = () => run(async () => {
    await request(endpoint + "/restore", { method: "POST", body: JSON.stringify({ name: copy.name, singleServer }) })
    signInAfterRestore()
  })
  const bring = () => run(async () =>
    imported(await request<BackupsView>(endpoint + "/parts", { method: "POST", body: JSON.stringify({ name: copy.name, parts: chosen }) }), chosen))
  const figures = [["Pedidos", "orders"], ["Clientes", "customers"]] as const
  return <Modal aria-labelledby="restore-data" onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    <div className={`${reviewContent} gap-3!`}>
      <Typography variant="h2" id="restore-data">Restaurar cópia de {when(copy.createdAt)}?</Typography>
      <ChoiceGroup label="Trazer da cópia" options={scopes} value={scope} disabled={busy}
        change={value => { setScope(value); if (value === "parts" && !parts) void read() }} />
      {scope === "all" && <>
        <table className="w-full border-collapse tabular-nums [&_td]:py-2 [&_td]:text-right [&_th]:py-2 [&_tr]:border-0 [&_tr]:border-b [&_tr]:border-solid [&_tr]:border-rule">
          <thead><tr><td /><th scope="col" className="text-right">Agora</th><th scope="col" className="text-right">Na cópia</th></tr></thead>
          <tbody>{figures.map(([label, key]) => <tr key={key}>
            <th scope="row" className="text-left font-normal">{label}</th><td>{count(preview.current[key])}</td><td><b>{count(preview.copy[key])}</b></td>
          </tr>)}</tbody>
        </table>
        <div><b>Contas na cópia</b><div>{preview.copy.logins.join(", ") || "Nenhuma"}</div></div>
        <div><b>Mantidos deste computador</b><div>Telas registradas, endereços na rede e token da Cloudflare</div></div>
        <Notice severity="warning">Todos os dados atuais serão substituídos. Contas e senhas voltam às da cópia e todos precisam entrar de novo.</Notice>
        {fromFile && <div>
          <b>Evite dividir os pedidos entre dois servidores</b>
          <div className="my-1">Mantenha o servidor antigo desligado. Para um ensaio, deixe este computador fora da rede do restaurante e sem internet.</div>
          <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
            <input type="checkbox" className="size-6 shrink-0" checked={singleServer} disabled={busy}
              onChange={event => setSingleServer(event.target.checked)} />
            Confirmei que só um servidor vai receber pedidos
          </label>
        </div>}
        {remote && <Notice severity="warning">Você está fora do restaurante. Confira se a sua conta está na cópia: sem ela, só o computador do servidor abre o Primos de novo.</Notice>}
      </>}
      {scope === "parts" && parts && <PartsChoice preview={parts} chosen={chosen} disabled={busy}
        toggle={part => setChosen(list => list.includes(part) ? list.filter(other => other !== part) : [...list, part])} />}
      {(scope === "all" || parts) && <span>Os dados atuais são salvos antes em uma nova cópia.</span>}
      {notice}
      {busy && <Loading row>{scope === "all" ? "Restaurando. Não feche o Primos." : parts ? "Importando. Não feche o Primos." : "Lendo a cópia…"}</Loading>}
      <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
        <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
        {scope === "all" ? <Button type="button" variant="contained" color="error" disabled={busy || (fromFile && !singleServer)} onClick={() => void restore()}>Substituir os dados</Button>
          : parts || busy ? <Button type="button" variant="contained" color="primary" disabled={busy || !chosen.length} onClick={() => void bring()}>Importar</Button>
          : <Button type="button" onClick={() => void read()}>Tentar de novo</Button>}
      </div>
    </div>
  </Modal>
}

const minute = 60_000
/** "Hoje às 14:30 · Há 18 minutos" */
function moment(at: string, now: number) {
  const past = Math.max(0, now - Date.parse(at)), day = financialDate(Date.parse(at)), many = (n: number, one: string, more: string) => `Há ${n} ${n === 1 ? one : more}`
  const date = day === financialDate(now) ? "Hoje" : day === financialDate(now - 86_400_000) ? "Ontem" : new Date(at).toLocaleDateString("pt-BR")
  return date + " às " + new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + " · "
    + (past < minute ? "Agora há pouco" : past < 60 * minute ? many(Math.floor(past / minute), "minuto", "minutos") : past < 1440 * minute ? many(Math.floor(past / minute / 60), "hora", "horas") : many(Math.floor(past / minute / 1440), "dia", "dias"))
}

/** Whether the restaurant's data would survive the loss of this computer, and what to do when it would not. */
function Protection({ health }: { health: BackupsView["health"] }) {
  const { clock } = useLive(), known = health === "unavailable" ? undefined : health
  const problems: { text: string; severity: "error" | "warning"; next?: string }[] = backupWarnings(health, clock)
  if (known?.daily && !known.outside) problems.push({ severity: "warning", text: "Nenhuma cópia fora deste computador", next: "Se este computador quebrar, os dados se perdem. Escolha uma pasta em Cópia fora deste computador." })
  const { rehearsal, outside } = known ?? {}
  if (known?.latest && !rehearsal) problems.push({ severity: "warning", text: "Recuperação ainda não testada", next: "Toque em Salvar e testar cópia." })
  const row = (title: string, text: string, detail?: string) => <div className={managementRow}><div><b>{title}</b>{detail && <small>{detail}</small>}</div><span className="text-right">{text}</span></div>
  return <section aria-label="Proteção dos dados" className={managementPanel}>
    <Typography variant="h2" className="mb-3">Proteção dos dados</Typography>
    {problems.map(({ text, severity, next }) => <Notice key={text} severity={severity}><b className="block">{text}</b>{next}</Notice>)}
    {known && <>
      {row("Última cópia local", known.latest ? moment(known.latest, clock) : "Nenhuma", known.latest ? known.latestTested ? "Lida por inteiro e recuperada em teste" : "Lida por inteiro. Recuperação desta cópia ainda não testada" : undefined)}
      {known.attempt?.problem && row("Última tentativa local", moment(known.attempt.at, clock), "Não concluída")}
      {row("Última cópia externa", !outside ? "Não configurada" : outside.sentAt ? moment(outside.sentAt, clock) : "Nenhuma", outside?.sentAt ? "Relida e conferida na pasta" : undefined)}
      {outside?.failedAt && row("Última falha externa", moment(outside.failedAt, clock))}
      {row("Último teste de recuperação", rehearsal?.lastSuccess ? moment(rehearsal.lastSuccess, clock) : "Nunca aprovado", rehearsal?.lastSuccess ? "Aprovado" + (known.seconds ? ` em ${known.seconds} s` : "") : undefined)}
      {outside && row("Último teste da cópia externa", outside.testedAt ? moment(outside.testedAt, clock) : "Ainda não realizado", outside.testedAt ? "Senha e recuperação aprovadas" : undefined)}
      {!problems.length && row("Situação", known.latest ? "Nenhum problema identificado" : "Sem cópias para avaliar")}
    </>}
  </section>
}

function PasswordDialog({ name, open, close, action = "Abrir cópia", doing = "Abrindo…" }: { name: string; open: (password: string) => Promise<void>; close: () => void; action?: string; doing?: string }) {
  const { busy, run, notice } = useAction()
  const [password, setPassword] = useState("")
  return <Modal aria-labelledby="copy-password" onCancel={event => { if (busy) event.preventDefault(); else close() }}>
    <form className={reviewContent} onSubmit={event => { event.preventDefault(); void run(() => open(password)) }}>
      <Typography variant="h2" id="copy-password">Senha da cópia</Typography>
      <span>{name}</span>
      <Field label="Senha" type="password" autoComplete="off" autoFocus required value={password} disabled={busy}
        input={{ maxLength: outsidePassword.max, autoCapitalize: "none", spellCheck: false, enterKeyHint: "go" }}
        onChange={event => setPassword(event.target.value)} />
      {notice}
      <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
        <Button type="button" disabled={busy} onClick={close}>Cancelar</Button>
        <Button type="submit" variant="contained" color="primary" disabled={busy || !password}>{busy ? doing : action}</Button>
      </div>
    </form>
  </Modal>
}

function Outside({ view, locked, update }: { view: BackupsView; locked: boolean; update: (view: BackupsView) => void }) {
  const { outside } = view
  const { busy, run, notice } = useAction()
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [tested, setTested] = useState<Result>()
  const test = async (password: string) => {
    setTested(undefined)
    const { test: { result }, ...next } = await request<BackupsView & { test: OutsideTest }>(endpoint + "/outside/test", { method: "POST", body: JSON.stringify({ password }) })
    update(next)
    setTesting(false)
    setTested(result === "passed" ? { ok: true, text: "A senha abriu a cópia externa e todos os dados voltaram iguais." }
      : { ok: false, text: result === "space" ? "Falta espaço neste computador para o teste." : "A cópia abriu, mas a recuperação não foi concluída. Guarde as cópias anteriores e tente de novo." })
  }
  const [folder, setFolder] = useState("")
  const [password, setPassword] = useState("")
  const [repeat, setRepeat] = useState("")
  const [checked, setChecked] = useState(false)
  const off = locked || busy
  const short = password.length < outsidePassword.min && !(outside && !password)
  const different = password !== repeat
  const post = async (path: string, body?: object) => {
    const next = await request<BackupsView>(endpoint + "/outside" + path, { method: "POST", body: body && JSON.stringify(body) })
    update(next)
    return next
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (!folder.trim() || short || different) return
    void run(async () => {
      const next = await post("", { folder, ...(password ? { password } : {}) })
      setEditing(false)
      setChecked(false)
      setPassword("")
      setRepeat("")
      if (!next.outside?.failed) return "Cópia enviada e conferida."
    })
  }
  const secret = { maxLength: outsidePassword.max, autoCapitalize: "none", spellCheck: false }
  return <section aria-label="Cópia fora deste computador" className={managementPanel}>
    <div className={stack}>
      <Typography variant="h2">Cópia fora deste computador</Typography>
            {outside?.sameDisk && <Notice severity="warning">Esta pasta fica no disco deste computador. Ela só protege os dados se for sincronizada com a nuvem.</Notice>}
      {outside && <div>
        <div className={managementRow}><span>Última cópia enviada</span><b>{outside.sentAt ? when(outside.sentAt) : "Nenhuma"}</b></div>
      </div>}
      {outside && !editing && <>
        {notice}
        {tested && <Notice severity={tested.ok ? "success" : "error"}>{tested.text}</Notice>}
        <div className={rowActions}>
          <Button type="button" disabled={off} onClick={() => void run(async () => { await post("/send"); return "Cópia enviada e conferida." })}>{busy ? "Aguarde…" : "Enviar agora"}</Button>
          {outside.sentAt && <Button type="button" disabled={off} onClick={() => setTesting(true)}>Testar cópia externa</Button>}
          <Button type="button" disabled={off} onClick={() => { setFolder(""); setEditing(true) }}>Alterar</Button>
          <Button type="button" color="error" className="min-[761px]:ml-auto" disabled={off} onClick={() => setRemoving(true)}>Desligar</Button>
        </div>
      </>}
      {(!outside || editing) && <form className={stack} onSubmit={submit} noValidate>
        <Field label="Pasta" value={folder} disabled={off} placeholder="E:\Primos" error={checked && !folder.trim()}
          hint={outside ? "Digite o caminho completo. O destino salvo fica oculto." : "Pendrive, pasta de rede ou pasta sincronizada com a nuvem"} input={{ maxLength: 240, autoCapitalize: "none", spellCheck: false }}
          onChange={event => setFolder(event.target.value)} />
        <Field label={outside ? "Nova senha" : "Senha"} type="password" autoComplete="new-password" value={password} disabled={off} error={checked && short}
          hint={checked && short ? `Use pelo menos ${outsidePassword.min} caracteres.` : outside ? "Em branco mantém a atual" : "Sem ela a cópia não abre. Guarde fora deste computador."}
          input={secret} onChange={event => setPassword(event.target.value)} />
        <Field label="Repita a senha" type="password" autoComplete="new-password" value={repeat} disabled={off} error={checked && different}
          hint={checked && different ? "As senhas não conferem." : undefined} input={secret} onChange={event => setRepeat(event.target.value)} />
        {notice}
        <div className={rowActions}>
          <Button type="submit" variant="contained" color="primary" disabled={off}>{busy ? "Aguarde…" : "Salvar e enviar"}</Button>
          {editing && <Button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</Button>}
        </div>
      </form>}
    </div>
    {testing && <PasswordDialog name="Última cópia enviada" open={test} close={() => setTesting(false)} action="Testar" doing="Testando…" />}
    {removing && <Modal aria-labelledby="remove-outside" onCancel={() => setRemoving(false)}>
      <div className={reviewContent}>
        <Typography variant="h2" id="remove-outside">Desligar a cópia fora deste computador?</Typography>
        <span>As cópias já enviadas continuam na pasta.</span>
        <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
          <Button type="button" onClick={() => setRemoving(false)}>Cancelar</Button>
          <Button type="button" variant="contained" color="error" disabled={off} onClick={() => {
            setRemoving(false)
            void run(async () => { await post("/remove"); setFolder("") })
          }}>Desligar</Button>
        </div>
      </div>
    </Modal>}
  </section>
}

const frequencies = [["hourly", "24 horas"], ["window", "Escolher horário"], ["daily", "Só a diária"]] as const
function Schedule({ view, locked, update }: { view: BackupsView; locked: boolean; update: (view: BackupsView) => void }) {
  const { schedule } = view
  const { busy, run, notice, failed } = useAction()
  const [mode, setMode] = useState(schedule.mode)
  const [start, setStart] = useState(schedule.mode === "window" ? schedule.start : "18:00")
  const [end, setEnd] = useState(schedule.mode === "window" ? schedule.end : "23:00")
  const off = locked || busy
  const invalid = mode === "window" && (!start || !end || start === end)
  const changed = mode !== schedule.mode || (schedule.mode === "window" && (start !== schedule.start || end !== schedule.end))
  const damaged = view.health !== "unavailable" && view.health.scheduleDamaged
  function submit(event: FormEvent) {
    event.preventDefault()
    if (off || invalid || (!changed && !damaged)) return
    const body: BackupSchedule = mode === "window" ? { mode, start, end } : { mode }
    void run(async () => {
      const next = await request<BackupsView>(endpoint + "/backup/schedule", { method: "POST", body: JSON.stringify(body) })
      update(next)
      return "Horário salvo."
    })
  }
  return <form className={stack} onSubmit={submit}>
    <ChoiceGroup label="Cópias a cada hora" options={frequencies} value={mode} change={setMode} disabled={off} />
    {mode === "window" && <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Início" type="time" required value={start} disabled={off} onChange={event => setStart(event.target.value)} />
        <Field label="Fim" type="time" required value={end} disabled={off} onChange={event => setEnd(event.target.value)} />
      </div>
      {invalid ? <Notice severity="error">Informe horários diferentes para início e fim.</Notice>
        : <small>Horário de São Paulo. A última cópia sai às {end}{end < start ? " do dia seguinte" : ""}.</small>}
    </>}
    <small>A cópia diária continua. O Primos guarda as 30 diárias e as {hourlyKept} por hora mais recentes neste computador.
      {mode !== "daily" && (view.outside ? " As novas cópias também vão para a pasta externa." : " Configure uma pasta externa para proteger os dados se este computador quebrar.")}</small>
    {!view.daily && <small>Na demonstração, o horário fica salvo, mas as cópias automáticas ficam desligadas.</small>}
    {(!changed || failed) && notice}
    {(changed || damaged || busy) && <div className={rowActions}>
      <Button type="submit" variant="contained" disabled={off || invalid}>{busy ? "Salvando…" : "Salvar horário"}</Button>
    </div>}
  </form>
}

function Copies({ view, locked, update }: { view: BackupsView; locked: boolean; update: (view: BackupsView) => void }) {
  const { busy, run, notice } = useAction()
  const [testing, setTesting] = useState(false)
  const [all, setAll] = useState(false)
  const [restoring, setRestoring] = useState<{ copy: BackupCopy; preview: RestorePreview }>()
  const off = locked || busy
  const review = async (name: string, copies: BackupCopy[]) => {
    const preview = await request<RestorePreview>(endpoint + "/restore?" + new URLSearchParams({ name }))
    setRestoring({ copy: copies.find(copy => copy.name === name)!, preview })
  }
  const [protectedFile, setProtectedFile] = useState<File>()
  const send = async (file: File, password?: string) => {
    const result = await request<BackupsView & { name: string }>(endpoint + "/backup/import", { method: "POST", body: file,
      headers: password ? { "x-copy-password": encodeURIComponent(password) } : undefined })
    setProtectedFile(undefined)
    update(result)
    await review(result.name, result.copies)
  }
  const upload = (file: File) => void run(async () => {
    if (await file.slice(0, encryptedMark.length).text() === encryptedMark) setProtectedFile(file)
    else await send(file)
  })
  return <section aria-label="Cópias de segurança" className={managementPanel}>
    <div className={stack}>
      <Typography variant="h2">Cópias de segurança</Typography>
      <small>O Primos lê a cópia inteira antes de salvar. Para testar a recuperação, faça um ensaio com uma nova cópia.</small>
      <div className={rowActions}>
        <Button type="button" variant="contained" color="primary" disabled={off} onClick={() => void run(async () => {
          update(await request<BackupsView>(endpoint + "/backup", { method: "POST" }))
          return "Cópia salva."
        })}>{busy ? "Aguarde…" : "Salvar cópia agora"}</Button>
        <FileButton accept=".dump,.primos" disabled={off} pick={upload}>Importar cópia</FileButton>
      </div>
      {notice}
      <div className="border-0 border-y border-solid border-rule py-3">
        <div className={managementRow}>
          <div><b>Ensaio de restauração</b><small>{view.daily ? "Semanal, com a cópia diária." : "Só manual na demonstração."} Usa uma base separada e mantém os dados atuais.</small></div>
          <Button type="button" disabled={off} onClick={() => void run(async () => {
            setTesting(true)
            try {
              update(await request<BackupsView>(endpoint + "/backup/rehearse", { method: "POST", body: "{}" }))
            } finally { setTesting(false) }
          })}>Salvar e testar cópia</Button>
        </div>
        <div role="status" className="mt-2">
          <b className={testing || !view.rehearsal || view.rehearsal.result === "running" ? "" : view.rehearsal.result === "passed" ? "text-ok" : "text-danger"}>
            {testing ? "Salvando e testando…" : view.rehearsal ? rehearsalLabels[view.rehearsal.result] : "Ainda não realizado"}
          </b>
          {!testing && view.rehearsal?.at && " · " + when(view.rehearsal.at)}
          {view.rehearsal?.lastSuccess && view.rehearsal.result !== "passed" && <small>Último sucesso em {when(view.rehearsal.lastSuccess)}</small>}
          {!testing && view.rehearsal?.result === "running" && <small>Toque em Atualizar para ver o resultado.</small>}
          {!testing && view.rehearsal?.result === "failed" && <small>Mantenha as cópias anteriores. Confira o espaço e as ferramentas do PostgreSQL antes de tentar de novo.</small>}
        </div>
        <small>Não testa a senha nem o arquivo da cópia externa. Para isso, use Testar cópia externa.</small>
      </div>
      <Schedule view={view} locked={off} update={update} />
      <div>
        <b>Cópias salvas</b>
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
    {protectedFile && <PasswordDialog name={protectedFile.name} open={password => send(protectedFile, password)} close={() => setProtectedFile(undefined)} />}
    {restoring && <RestoreDialog {...restoring} remote={view.remote} close={() => setRestoring(undefined)} imported={(next, parts) => {
      setRestoring(undefined)
      update(next)
      void run(async () => "Importado: " + partNames.filter(part => parts.includes(part)).map(part => importParts[part].label).join(", ") + ".")
    }} />}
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
    {!view && !failed && online && <Loading>Carregando cópias…</Loading>}
    {view && <>
      {!view.local && <Notice severity="warning">Use os dados no computador do servidor.</Notice>}
      <Protection health={view.health} />
      <UpdatePanel locked={locked} />
      <Copies view={view} locked={locked} update={setView} />
      <Outside view={view} locked={locked} update={setView} />
      <Exports locked={locked} />
      <Customers locked={locked} />
    </>}
  </div>
}
