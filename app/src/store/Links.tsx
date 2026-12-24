import { useMemo, useState } from "react"
import Button from "@mui/material/Button"
import { DataTable, Dialog, Panel, Submit } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { rowActions } from "../styles"
import { money } from "../ticketLabels"
import { ChoiceGroup, Field, SelectField } from "../ui"
import { useReport } from "../useReport"
import type { StoreAdmin } from "./admin"
import { qrPng, qrSvg } from "./qr"
import { slug } from "./slug"
import { SaveBar, Tick, useEdit, type SectionProps } from "./StorePanel"
import { TableSettings } from "./Tables"
import { useStoreCall } from "./useStoreCall"

type Row = { code: string; name: string; path: string; campaignId: number | null; campaign: string | null; archived: boolean; createdAt: string; visits: number; orders: number; revenueCents: number | null; discountCents: number | null }
type Shown = { title: string; path: string }
const save = (blob: Blob, name: string) => { const url = URL.createObjectURL(blob); Object.assign(document.createElement("a"), { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 60_000) }
function QrDialog({ shown, data, close }: { shown: Shown; data: StoreAdmin; close: () => void }) {
  const address = data.door.origin + shown.path, [title, setTitle] = useState(shown.title), [note, setNote] = useState("Aponte a câmera do celular"), label = { title, note, color: data.published?.config.color ?? "#000000" }, svg = useMemo(() => qrSvg(address, label), [address, title, note, label.color]) // eslint-disable-line react-hooks/exhaustive-deps
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg), file = slug(title) || "qr"
  const print = () => { const page = window.open("", "_blank"); if (!page) return; page.document.title = title; const image = page.document.createElement("img"); image.style.cssText = "width:9cm;display:block;margin:1cm auto"; image.onload = () => { page.print() }; image.src = url; page.document.body.append(image) }
  return <Dialog title="QR code" close={close}><img src={url} alt={"QR code para " + address} className="mx-auto w-[min(300px,100%)] border border-solid border-rule" /><p className="text-center font-semibold [overflow-wrap:anywhere]">{address}</p><Field label="Título" value={title} input={{ maxLength: 28 }} onChange={e => setTitle(e.target.value)} /><Field label="Texto menor" value={note} input={{ maxLength: 48 }} onChange={e => setNote(e.target.value)} />
    <div className={rowActions}><Button href={address} target="_blank" rel="noopener noreferrer">Abrir destino</Button><Button onClick={print}>Imprimir</Button><Button onClick={() => save(new Blob([svg], { type: "image/svg+xml" }), file + ".svg")}>Baixar SVG</Button><Button variant="contained" color="primary" onClick={() => void qrPng(address, label).then(b => save(b, file + ".png"))}>Baixar PNG</Button></div></Dialog>
}
/** Which slips end with a QR code of the store. Part of the draft, so it starts when the store is published. */
function SlipCodes({ data, save, busy, error, rows }: SectionProps & { rows: Row[] }) {
  const { value: { slips }, set, changed } = useEdit({ slips: data.draft.slips }), put = (next: Partial<typeof slips>) => set({ slips: { ...slips, ...next } }), open = rows.filter(r => !r.archived || r.code === slips.link)
  return <Panel title="QR code nas vias impressas"><div className="grid gap-4"><div className="flex flex-wrap gap-x-5"><Tick label="Comprovante de pagamento" on={slips.receipt} change={receipt => put({ receipt })} /><Tick label="Conferência da embalagem" on={slips.packing} change={packing => put({ packing })} /></div>
    {(slips.receipt || slips.packing) && <ChoiceGroup label="O QR code abre" maxButtons={6} value={slips.link} change={link => put({ link })} options={[["", "Início da loja"], ...open.map(r => [r.code, r.name + (r.archived ? " (arquivado)" : "")] as const)]} />}</div>
    <SaveBar changed={changed} busy={busy} error={error} save={() => save("slips", { slips })} /></Panel>
}
export function LinksPanel(props: SectionProps) {
  const { data } = props
  const { online } = useLive(), [refresh, setRefresh] = useState(0), { data: rows = [] } = useReport<Row[]>("/api/online/links", online, refresh), { data: campaigns } = useReport<{ campaigns: { id: number; name: string }[] }>("/api/crm/lists", online, refresh), call = useStoreCall(), [shown, setShown] = useState<Shown>(), [editing, setEditing] = useState<{ code: string | null; name: string; path: string; campaignId: number | null }>(), done = () => { setEditing(undefined); setRefresh(n => n + 1) }, ready = !!data.door.origin && !!data.published
  const places: Shown[] = [{ title: "Início", path: "/" }, { title: "Entrega", path: "/?tipo=entrega" }, { title: "Retirada", path: "/?tipo=retirada" }], link = (r: Row) => r.path + (r.path.includes("?") ? "&" : "?") + "m=" + r.code
  const [kind, setKind] = useState("/"), where = (path: string) => path.startsWith("/p/") ? data.products.find(p => "/p/" + p.id === path)?.name ?? path : path.startsWith("/c/") ? data.categories.find(c => "/c/" + slug(c) === path) ?? path : places.find(p => p.path === path)?.title ?? path
  const choose = (value: string) => { setKind(value); setEditing(e => e && { ...e, path: value === "p" ? "/p/" + data.products[0]?.id : value === "c" ? "/c/" + slug(data.categories[0] ?? "") : value }) }
  return <div className="grid gap-5">{!ready && <Notice severity="warning">{data.published ? "Informe o endereço da loja em Integrações para gerar QR codes." : "Publique a loja para gerar QR codes."}</Notice>}
    <Panel title="QR codes da loja"><div className="flex flex-wrap gap-2">{places.map(p => <Button key={p.path} disabled={!ready} onClick={() => setShown({ ...p, title: p.path === "/" ? data.draft.name : p.title })}>{p.title}</Button>)}</div>
      <div className="mt-4 grid grid-cols-2 gap-3 max-[660px]:grid-cols-1"><SelectField label="Categoria" value="" disabled={!ready} onChange={e => e.target.value && setShown({ title: e.target.value, path: "/c/" + slug(e.target.value) })}><option value="">Escolher</option>{data.categories.map(c => <option key={c}>{c}</option>)}</SelectField><SelectField label="Produto" value="" disabled={!ready} onChange={e => { const p = data.products.find(x => x.id === e.target.value); if (p) setShown({ title: p.name, path: "/p/" + p.id }) }}><option value="">Escolher</option>{data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></div></Panel>
    <Panel title="Links de divulgação" action={<Button onClick={() => { setKind("/"); setEditing({ code: null, name: "", path: "/", campaignId: null }) }}>Novo link</Button>}>{call.error && !editing && <Notice severity="error">{call.error}</Notice>}{rows.length ? <DataTable label="Links de divulgação" columns={[{ title: "Link" }, { title: "Destino" }, { title: "Visitas", end: true }, { title: "Pedidos", end: true }, { title: "Conversão", end: true }, { title: "Vendas", end: true }, { title: "Descontos", end: true }, { title: "", end: true }]} rows={rows.map(r => ({ key: r.code, cells: [r.name + (r.campaign ? " · " + r.campaign : "") + (r.archived ? " · arquivado" : ""), where(r.path), r.visits, r.orders, r.visits ? (r.orders / r.visits).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : "—", r.revenueCents === null ? "—" : money(r.revenueCents / 100), r.discountCents === null ? "—" : money(r.discountCents / 100), <span key="a" className="flex flex-wrap justify-end gap-2">{!r.archived && <Button disabled={!ready} onClick={() => setShown({ title: r.name, path: link(r) })}>QR code</Button>}{!r.archived && <Button onClick={() => { setKind(r.path.startsWith("/p/") ? "p" : r.path.startsWith("/c/") ? "c" : r.path); setEditing({ code: r.code, name: r.name, path: r.path, campaignId: r.campaignId }) }}>Editar</Button>}<Button disabled={call.blocked} onClick={() => void call.send("links", { action: "archive", code: r.code, archived: !r.archived }, done)}>{r.archived ? "Reativar" : "Arquivar"}</Button></span>] }))} /> : <p>Nenhum link criado.</p>}</Panel>
    <SlipCodes {...props} rows={rows} />
    <TableSettings show={t => ready && setShown({ title: "Mesa " + t.name, path: "/mesa/" + t.code })} />
    {editing && <Dialog title={editing.code ? "Editar link" : "Novo link"} busy={call.busy} close={() => setEditing(undefined)}><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void call.send("links", { action: "save", ...editing }, done) }}><Field label="Onde vai ser usado" required value={editing.name} input={{ maxLength: 60, placeholder: "Instagram, panfleto, embalagem" }} onChange={e => setEditing({ ...editing, name: e.target.value })} /><ChoiceGroup label="Abre" value={kind} change={choose} options={[...places.map(p => [p.path, p.title] as const), ["c", "Categoria"], ["p", "Produto"]]} />
      {kind === "c" && <SelectField label="Categoria" value={editing.path} onChange={e => setEditing({ ...editing, path: e.target.value })}>{data.categories.map(c => <option key={c} value={"/c/" + slug(c)}>{c}</option>)}</SelectField>}{kind === "p" && <SelectField label="Produto" value={editing.path} onChange={e => setEditing({ ...editing, path: e.target.value })}>{data.products.map(p => <option key={p.id} value={"/p/" + p.id}>{p.name}</option>)}</SelectField>}
      {!!campaigns?.campaigns.length && <SelectField label="Campanha (opcional)" value={String(editing.campaignId ?? "")} onChange={e => setEditing({ ...editing, campaignId: e.target.value ? Number(e.target.value) : null })}><option value="">Nenhuma</option>{campaigns.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>}<Submit error={call.error} busy={call.busy} disabled={call.blocked || !editing.name.trim()} back={() => setEditing(undefined)}>Salvar link</Submit></form></Dialog>}
    {shown && <QrDialog shown={shown} data={data} close={() => setShown(undefined)} />}</div>
}
