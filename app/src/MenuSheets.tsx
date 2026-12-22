import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { download, importMenuSheet } from "./api"
import FileButton from "./FileButton"
import { maxSheetBytes, type MenuReview } from "./menuChanges"
import { MenuDialog, MenuReviewList } from "./MenuReviewDialog"
import { Notice } from "./Shell"
import { managementRow } from "./styles"

const formats = ["xlsx", "csv"] as const

export default function MenuSheets({ online, close }: { online: boolean; close: () => void }) {
  const [review, setReview] = useState<{ file: File; found: MenuReview }>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  async function run(action: () => Promise<string | void>) {
    if (busy) return
    setBusy(true)
    setResult(undefined)
    try {
      const text = await action()
      if (text) setResult({ ok: true, text })
    } catch (reason) { setResult({ ok: false, text: reason instanceof Error ? reason.message : "Não foi possível concluir." }) }
    finally { setBusy(false) }
  }
  const notice = <>
    {!online && <Notice severity="error">Servidor indisponível</Notice>}
    {result && <Notice severity={result.ok ? "success" : "error"}>{result.text}</Notice>}
  </>
  if (review) {
    const count = review.found.products.length
    return <MenuDialog title="Conferir importação" busy={busy} close={close} footer={<>
      <Button type="button" disabled={busy} onClick={() => { setReview(undefined); setResult(undefined) }}>Voltar</Button>
      <Button type="button" variant="contained" color="primary" disabled={busy || !online || !count || review.found.problems.length > 0}
        onClick={() => void run(async () => {
          const { version } = await importMenuSheet(review.file, review.found.digest)
          setReview(undefined)
          return `Cardápio publicado na versão ${version}.`
        })}>{busy ? "Publicando…" : `Publicar em ${count} ${count === 1 ? "produto" : "produtos"}`}</Button>
    </>}>
      {notice}
      <span>{review.file.name}</span>
      <MenuReviewList review={review.found} />
    </MenuDialog>
  }
  const row = (label: string, name: string, template: boolean) => <div className={managementRow}>
    <b>{label}</b>
    <div className="flex gap-3">{formats.map(format => <Button key={format} type="button" className="min-h-12" disabled={busy || !online} aria-label={`${label} em ${format.toUpperCase()}`}
      onClick={() => void run(() => download("/api/menu/sheet?" + new URLSearchParams({ format, ...(template ? { template: "1" } : {}) }), `${name}.${format}`))}>{format.toUpperCase()}</Button>)}</div>
  </div>
  return <MenuDialog title="Planilha do cardápio" busy={busy} close={close}>
    {notice}
    <div>
      {row("Baixar cardápio", "primos-cardapio", false)}
      {row("Baixar modelo vazio", "primos-cardapio-modelo", true)}
    </div>
    <section className="grid justify-items-start gap-3" aria-label="Importar">
      <Typography variant="h3" className="text-[1.05rem] font-bold">Importar</Typography>
      <FileButton accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy || !online}
        pick={file => void run(async () => {
          if (file.size > maxSheetBytes) throw new Error("O arquivo passa de 2 MB.")
          setReview({ file, found: await importMenuSheet(file) })
        })}>Escolher arquivo</FileButton>
    </section>
  </MenuDialog>
}
