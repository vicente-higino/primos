import { useEffect, useRef, useState } from "react"
import Button from "@mui/material/Button"
import { fileAddress, request } from "../api"
import FileButton from "../FileButton"
import { Dialog, Loaded, Panel } from "../financial/parts"
import { useLive } from "../live"
import { Notice } from "../Shell"
import { rowActions } from "../styles"
import { ChoiceGroup, Field, Loading } from "../ui"
import { useReport } from "../useReport"
import type { Picture } from "./config"
import { draw, encode, openPhoto, type Crop } from "./photo"
import { useStoreCall } from "./useStoreCall"

type Image = { id: string; name: string; width: number; height: number; size: number; archived: boolean; used: boolean; createdAt: string }
type List = { images: Image[]; used: number; limit: number }
const known = new Map<string, Promise<string>>()
/** A photo of the store on the staff screens, which need the login to read it. */
export const photoAddress = (id: string) => { let url = known.get(id); if (!url) known.set(id, url = fileAddress("/api/online/images/" + id + "?w=640").catch(error => { known.delete(id); throw error })); return url }
export function Thumb({ id, alt, className = "h-20 w-20" }: { id: string; alt: string; className?: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => { let live = true; void photoAddress(id).then(u => { if (live) setUrl(u) }, () => {}); return () => { live = false } }, [id])
  return url ? <img src={url} alt={alt} className={`rounded-md object-cover ${className}`} /> : <span className={`block rounded-md bg-chip ${className}`} />
}
const shapes = { product: ["Produto", 4 / 3], square: ["Quadrada", 1], wide: ["Capa ou banner", 5 / 2] } as const
type Shape = keyof typeof shapes

function Editor({ file, shape: first, close, saved }: { file: File; shape: Shape; close: () => void; saved: (id: string) => void }) {
  const [image, setImage] = useState<ImageBitmap>(), [shape, setShape] = useState<Shape>(first), [place, setPlace] = useState({ x: 50, y: 50, zoom: 1 }), [error, setError] = useState(""), [busy, setBusy] = useState(false), canvas = useRef<HTMLCanvasElement>(null), crop: Crop = { ratio: shapes[shape][1], ...place }
  useEffect(() => { let live = true, open: ImageBitmap | undefined; openPhoto(file).then(i => { open = i; if (live) setImage(i); else i.close() }, reason => { if (live) setError((reason as Error).message) }); return () => { live = false; open?.close() } }, [file])
  useEffect(() => { if (image && canvas.current) draw(image, crop, 640, canvas.current) })
  const send = async () => { if (!image) return; setBusy(true); setError(""); try { const { id } = await request<{ id: string }>("/api/online/images?name=" + encodeURIComponent(file.name.replace(/\.\w+$/, "")), { method: "POST", headers: { "content-type": "application/octet-stream" }, body: await encode(image, crop) }); saved(id) } catch (reason) { setError((reason as Error).message) } finally { setBusy(false) } }
  const slider = (label: string, key: "x" | "y" | "zoom", min: number, max: number, step: number) => <label className="grid gap-1 font-semibold">{label}<input type="range" className="h-12 w-full accent-accent" min={min} max={max} step={step} value={place[key]} onChange={e => setPlace({ ...place, [key]: Number(e.target.value) })} /></label>
  return <Dialog title="Ajustar a foto" busy={busy} close={close} wide><canvas ref={canvas} className="w-full rounded-md bg-chip" aria-label="Como a foto vai aparecer" role="img" /><ChoiceGroup label="Formato" value={shape} change={setShape} options={(Object.keys(shapes) as Shape[]).map(s => [s, shapes[s][0]] as const)} />
    <div className="grid grid-cols-3 gap-4 max-[660px]:grid-cols-1">{slider("Aproximar", "zoom", 1, 3, .05)}{slider("Esquerda ou direita", "x", 0, 100, 1)}{slider("Cima ou baixo", "y", 0, 100, 1)}</div>{error && <Notice severity="error" role="alert">{error}</Notice>}
    <div className={rowActions}><Button disabled={busy} onClick={close}>Voltar</Button><Button variant="contained" color="primary" disabled={!image || busy} onClick={() => void send()}>{busy ? "Enviando…" : "Usar esta foto"}</Button></div></Dialog>
}
export function Upload({ shape = "product", saved, label = "Enviar foto" }: { shape?: Shape; saved: (id: string) => void; label?: string }) {
  const { online } = useLive(), [file, setFile] = useState<File>()
  return <><FileButton accept="image/*" disabled={!online} pick={setFile}>{label}</FileButton>{file && <Editor file={file} shape={shape} close={() => setFile(undefined)} saved={id => { setFile(undefined); saved(id) }} />}</>
}
/** One picture of the configuration: choose a sent photo or send another, and describe it. */
export function PictureField({ label, value, change, shape, mayUpload }: { label: string; value: Picture | null; change: (next: Picture | null) => void; shape: Shape; mayUpload: boolean }) {
  const { online } = useLive(), [choosing, setChoosing] = useState(false), { data, failed } = useReport<List>("/api/online/images", online && choosing, 0), pick = (id: string) => { change({ id, alt: value?.alt ?? "", x: 50, y: 50 }); setChoosing(false) }
  return <div className="grid gap-2"><b>{label}</b>{value && <div className="flex flex-wrap items-end gap-3"><Thumb id={value.id} alt={value.alt} className="h-24 w-36" /><Field className="min-w-52 flex-1" label="Descrição da foto, para quem não a vê" value={value.alt} input={{ maxLength: 160 }} onChange={e => change({ ...value, alt: e.target.value })} /></div>}
    <div className="flex flex-wrap gap-2">{mayUpload && <Upload shape={shape} saved={pick} label={value ? "Trocar foto" : "Enviar foto"} />}<Button onClick={() => setChoosing(true)}>Escolher das enviadas</Button>{value && <Button color="error" onClick={() => change(null)}>Retirar</Button>}</div>
    {choosing && <Dialog title="Fotos enviadas" close={() => setChoosing(false)} wide><div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">{data?.images.filter(i => !i.archived).map(i => <button key={i.id} type="button" className="grid min-h-12 cursor-pointer gap-1 rounded-md border border-solid border-rule bg-white p-2 text-left" onClick={() => pick(i.id)}><Thumb id={i.id} alt="" className="h-24 w-full" /><span className="[overflow-wrap:anywhere]">{i.name}</span></button>)}</div>{!data && (failed ? <Notice severity="error">Não foi possível carregar as fotos. Feche e abra de novo.</Notice> : <Loading>Carregando fotos…</Loading>)}{data && !data.images.some(i => !i.archived) && <p>Nenhuma foto enviada.</p>}</Dialog>}</div>
}
export function PhotoLibrary() {
  const { online } = useLive(), [refresh, setRefresh] = useState(0), report = useReport<List>("/api/online/images", online, refresh), call = useStoreCall(), [archived, setArchived] = useState(false), again = () => setRefresh(n => n + 1)
  return <Panel title="Fotos" action={<Upload saved={again} />}><Loaded what="fotos" {...report}>{data => <><p>{(data.used / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de {data.limit / 1e6} MB</p>{call.error && <Notice severity="error">{call.error}</Notice>}
    <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4">{data.images.filter(i => i.archived === archived).map(i => <figure key={i.id} className="grid content-start gap-2"><Thumb id={i.id} alt={i.name} className="h-32 w-full" /><figcaption className="[overflow-wrap:anywhere]">{i.name}{i.used && <b className="block text-ok">Em uso</b>}</figcaption>{archived ? <div className="grid gap-2"><Button disabled={call.blocked} onClick={() => void call.send("images/archive", { id: i.id, archived: false }, again)}>Restaurar</Button><Button color="error" disabled={call.blocked} onClick={() => void call.send("images/delete", { id: i.id }, again)}>Apagar</Button></div> : !i.used && <Button disabled={call.blocked} onClick={() => void call.send("images/archive", { id: i.id, archived: true }, again)}>Arquivar</Button>}</figure>)}</div>
    {!data.images.some(i => i.archived === archived) && <p>{archived ? "Nenhuma foto arquivada." : "Nenhuma foto enviada."}</p>}<div className="mt-4"><Button onClick={() => setArchived(!archived)}>{archived ? "Ver fotos em uso" : "Ver arquivadas"}</Button></div></>}</Loaded></Panel>
}
