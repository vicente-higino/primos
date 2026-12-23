import { useState } from "react"
import Button from "@mui/material/Button"
import { Dialog, Line, Loaded, Panel, Submit } from "../financial/parts"
import { Notice } from "../Shell"
import { managementRow, rowActions } from "../styles"
import { ChoiceGroup, Empty, Field, SelectField } from "../ui"
import { query, useCommand, useCrm, useData } from "./context"
import { plural } from "./customerParts"
import { channelList, channels, type Channel, type Template } from "./model"

// Made up on purpose: a draft never shows a real customer.
const example: Record<string, string> = { primeiro_nome: "Ana", pontos: "120", cashback: "R$ 8,50", recompensa: "Batata frita grátis", cupom: "VOLTE10", validade: "31/01", nivel: "Ouro" }
const purposes = ["Oferta", "Aniversário", "Lembrete de recompensa", "Saldo de fidelidade", "Reativação", "Cupom"]
const variable = /\{([^{}]*)\}/g
const unknown = (body: string) => [...body.matchAll(variable)].map(m => m[1]).filter(name => !Object.hasOwn(example, name))
const filled = (body: string) => body.replace(variable, (all, name: string) => example[name] ?? all)

function Policy() {
  const { access, lists } = useCrm(), { busy, blocked, error, send } = useCommand(), config = lists.config, [text, setText] = useState(config.policy), may = access["customers.consent"]
  return <Panel title="Texto de permissão"><form className="grid gap-3" onSubmit={e => { e.preventDefault(); void send("policyText", { version: config.version, policy: text.trim() }, undefined, "Texto salvo.") }}>
    <Field label="O que o cliente ouve ou lê antes de aceitar" multiline minRows={3} disabled={!may} value={text} onChange={e => setText(e.target.value.slice(0, 500))} />
    {may && <Submit error={error} busy={busy} disabled={blocked || !text.trim() || text.trim() === config.policy.trim()}>Salvar texto</Submit>}
  </form></Panel>
}

function TemplateForm({ template, close }: { template?: Template; close: () => void }) {
  const { busy, blocked, error, send } = useCommand(), [f, setF] = useState({ name: template?.name ?? "", channel: template?.channel ?? "whatsapp" as Channel, purpose: template?.purpose ?? purposes[0], body: template?.body ?? "" }), wrong = unknown(f.body)
  return <Dialog title={template ? "Editar modelo" : "Novo modelo"} busy={busy} close={close}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void send("saveTemplate", { id: template?.id, version: template?.version, ...f }, close, "Modelo salvo.") }}>
    <Field label="Nome" required value={f.name} input={{ maxLength: 80 }} onChange={e => setF({ ...f, name: e.target.value })} />
    <ChoiceGroup label="Finalidade" value={f.purpose} change={purpose => setF({ ...f, purpose })} options={purposes.map(p => [p, p] as const)} />
    <SelectField label="Permissão exigida" value={f.channel} onChange={e => setF({ ...f, channel: e.target.value as Channel })}>{channelList.map(c => <option key={c} value={c}>{channels[c]}</option>)}</SelectField>
    <Field label="Mensagem" required multiline minRows={4} value={f.body} error={wrong.length > 0} hint={wrong.length > 0 && "Não existe: " + wrong.map(w => `{${w}}`).join(", ")} onChange={e => setF({ ...f, body: e.target.value.slice(0, 1000) })} />
    <div role="group" aria-label="Inserir dado do cliente" className="flex flex-wrap gap-2">{Object.keys(example).map(name => <Button key={name} type="button" onClick={() => setF({ ...f, body: (f.body + (f.body && !/\s$/.test(f.body) ? " " : "") + `{${name}}`).slice(0, 1000) })}>{`{${name}}`}</Button>)}</div>
    {f.body.trim() && <div className="rounded-md bg-chip p-3"><b>Prévia com cliente fictício</b><p className="mb-0 whitespace-pre-wrap">{filled(f.body)}</p></div>}
    <Submit error={error} busy={busy} disabled={blocked || !f.name.trim() || !f.body.trim() || wrong.length > 0} back={close}>Salvar modelo</Submit>
  </form></Dialog>
}

function Templates() {
  const { access } = useCrm(), { data, failed, problem } = useData<Template[]>("templates"), { blocked, error, send } = useCommand(), [editing, setEditing] = useState<Template | "new">(), may = access["campaigns.manage"]
  return <Panel title="Modelos de mensagem" action={may && <Button variant="contained" color="primary" onClick={() => setEditing("new")}>Novo modelo</Button>}>
    <Notice severity="info">Simulação. Nada é enviado.</Notice>{error && <p role="alert" className="text-danger!">{error}</p>}
    <Loaded what="modelos" data={data} failed={failed} problem={problem}>{rows => rows.length ? <ul aria-label="Modelos" className="m-0 list-none p-0">{rows.map(t => <li key={t.id} className={managementRow}><div className="min-w-0 flex-[1_1_260px]"><b>{t.name}</b><small>{t.purpose} · {channels[t.channel]}</small><span className="block whitespace-pre-wrap">{filled(t.body)}</span></div>
      {may && <div className={rowActions}><Button onClick={() => setEditing(t)}>Editar</Button><Button disabled={blocked} onClick={() => void send("saveTemplate", { id: t.id, version: t.version, name: t.name, channel: t.channel, purpose: t.purpose, body: t.body, archived: true }, undefined, "Modelo arquivado.")}>Arquivar</Button></div>}</li>)}</ul> : <Empty>Nenhum modelo.</Empty>}</Loaded>
    {editing && <TemplateForm template={editing === "new" ? undefined : editing} close={() => setEditing(undefined)} />}
  </Panel>
}

function Audience() {
  const { lists } = useCrm(), [segment, setSegment] = useState(""), [channel, setChannel] = useState<Channel>("whatsapp")
  const { data, current, failed } = useData<{ members: number; allowed: number }>(segment ? "audience?" + query({ segment, channel }) : null)
  return <Panel title="Quem permitiu contato">{lists.segments.length ? <div className="grid gap-4">
    <ChoiceGroup label="Segmento" maxButtons={6} value={segment} change={setSegment} placeholder="Escolha o segmento" options={lists.segments.map(s => [String(s.id), s.name] as const)} />
    <SelectField label="Permissão" value={channel} onChange={e => setChannel(e.target.value as Channel)}>{channelList.map(c => <option key={c} value={c}>{channels[c]}</option>)}</SelectField>
    {failed ? <Notice severity="error">Falha ao contar.</Notice> : segment && data && <div role="status" className={current ? "" : "opacity-60"}><Line label="No segmento" value={plural(data.members, "cliente", "clientes")} /><Line label="Permitiram" value={plural(data.allowed, "cliente", "clientes")} strong /></div>}
  </div> : <Empty>Nenhum segmento.</Empty>}</Panel>
}

export default function Contact() {
  const { access } = useCrm()
  return <div className="grid gap-4"><Policy />{(access["campaigns.manage"] || access["customers.consent"]) && <Templates />}{access["campaigns.manage"] && <Audience />}</div>
}
