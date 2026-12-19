import { useState } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import SearchField from "./SearchField"
import { normalize } from "./search"
import { modalHeading } from "./styles"
import { CloseButton, Modal } from "./ui"

export type SourceAction = { label: string; run: () => void; disabled?: boolean }
export type SourceRow = { key: string; label: string; detail: string; note?: string; actions: SourceAction[] }
export type SourceSection = { key: string; title?: string; actions?: SourceAction[]; rows: SourceRow[] }

/**
 * Picks something from another product with one tap: each row carries its own actions (Copiar, Vincular),
 * so there is no mode to set first. A disabled action says why in the row's note.
 */
export default function SourcePicker({ title, search, sections, close }: {
  title: string; search: string; sections: SourceSection[]; close: () => void
}) {
  const [query, setQuery] = useState("")
  const words = normalize(query.trim())
  const shown = sections.flatMap(section => {
    const all = normalize(section.title ?? "").includes(words)
    const rows = all ? section.rows : section.rows.filter(row => normalize(row.label + " " + row.detail).includes(words))
    return rows.length ? [{ ...section, rows }] : []
  })
  const act = (action: SourceAction) => () => { action.run(); close() }
  // React passes the cancel event up to the product editor holding this picker; stop it here so Escape closes only the picker.
  return <Modal variant="panel" aria-labelledby="source-picker-title" onCancel={event => { event.stopPropagation(); close() }}
    className="h-[min(760px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(620px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)]">
      <div className={`${modalHeading} border-0 border-b border-solid border-rule px-[18px] py-2 max-[660px]:px-3`}>
        <Typography variant="h2" id="source-picker-title">{title}</Typography>
        <CloseButton onClick={close} />
      </div>
      <SearchField className="px-[18px] pt-3 max-[660px]:px-3" label={search} value={query} update={setQuery} />
      <div className="min-h-0 overflow-y-auto overscroll-contain px-[18px] py-2 max-[660px]:px-3">
        {!shown.length && <p className="text-muted">Nada encontrado</p>}
        {shown.map(section => <section key={section.key} className="border-0 border-b border-solid border-rule py-2">
          {section.title && <div className="flex flex-wrap items-center justify-between gap-2">
            <Typography variant="h3" className="m-0 text-[1.05rem] font-bold [overflow-wrap:anywhere]">{section.title}</Typography>
            {section.actions?.map(action => <Button key={action.label} type="button" className="min-h-12" disabled={action.disabled}
              onClick={act(action)}>{action.label}</Button>)}
          </div>}
          {section.rows.map(row => <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-1.5 max-[480px]:grid-cols-1">
            <div className="[overflow-wrap:anywhere]">
              <span className="font-semibold">{row.label}</span>
              <small className="block text-muted">{row.detail}</small>
              {row.note && <small className="block text-warning">{row.note}</small>}
            </div>
            <div className="flex gap-2">
              {row.actions.map(action => <Button key={action.label} type="button" className="min-h-12 min-w-[96px] max-[480px]:flex-1"
                aria-label={action.label + " " + row.label + (section.title ? " de " + section.title : "")} disabled={action.disabled}
                onClick={act(action)}>{action.label}</Button>)}
            </div>
          </div>)}
        </section>)}
      </div>
    </div>
  </Modal>
}
