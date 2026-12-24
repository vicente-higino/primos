import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { Access } from "../permissions"
import SearchField from "../SearchField"
import { CloseButton, Modal } from "../ui"
import { HelpContext, useHelp } from "./context"
import { findGuides, guidesAt, guidesByView, openGuides, type Guide, type GuideId, type Place } from "./guides"

type Opened = { place: string; guide?: Guide }

/** Names of buttons and fields come between **. */
function Text({ children }: { children: string }) {
  return children.split("**").map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part)
}

function GuideList({ label, guides, pick }: { label: string; guides: Guide[]; pick: (guide: Guide) => void }) {
  return <section aria-label={label}>
    <Typography variant="h3" className="px-2 pt-3 pb-1 text-[.94rem] text-muted">{label}</Typography>
    <ul className="m-0 grid list-none gap-1 p-0">
      {guides.map(guide => <li key={guide.id}>
        <Button variant="text" className="min-h-[52px] w-full justify-between gap-3 text-left [overflow-wrap:anywhere]" onClick={() => pick(guide)}>
          <span className="min-w-0">{guide.title}</span><span aria-hidden="true">›</span>
        </Button>
      </li>)}
    </ul>
  </section>
}

function HelpPanel({ all, views, start, close }: { all: Guide[]; views: readonly Place[]; start: Opened; close: () => void }) {
  const [guide, setGuide] = useState(start.guide)
  const [query, setQuery] = useState("")
  const title = useRef<HTMLHeadingElement>(null)
  // The title takes the focus, so the search does not bring up the keyboard of a phone, and a screen reader starts there.
  useEffect(() => title.current?.focus(), [guide])
  const here = guidesAt(all, start.place), others = all.filter(g => !here.includes(g)), found = findGuides(all, query)
  return <Modal variant="panel" aria-labelledby="help-title" onCancel={close} className="w-[min(560px,95vw)]">
    <div className="grid h-[min(640px,94dvh,var(--visible-height,100dvh))] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]">
      <header className="grid gap-2 border-0 border-b border-solid border-rule p-3">
        <div className="flex items-center gap-2">
          {guide && all.length > 1 && <Button aria-label="Voltar para todos os guias" onClick={() => setGuide(undefined)}>‹ Guias</Button>}
          {!guide && <Typography variant="h2" id="help-title" ref={title} tabIndex={-1} className="pl-2 outline-none">Ajuda</Typography>}
          <CloseButton className="ml-auto" onClick={close} />
        </div>
        {!guide && all.length > 6 && <SearchField label="Buscar na ajuda" value={query} update={setQuery} />}
      </header>
      <div key={guide?.id ?? "list"} className="overflow-y-auto overscroll-contain p-2">
        {guide ? <article className="grid gap-4 p-3 text-[1.07rem] [overflow-wrap:anywhere]">
          <Typography variant="h2" id="help-title" ref={title} tabIndex={-1} className="outline-none">{guide.title}</Typography>
          <ol className="m-0 grid list-decimal gap-3 pl-6">{guide.steps.map(step => <li key={step} className="pl-1"><Text>{step}</Text></li>)}</ol>
          {guide.wrong && <p className="m-0 border-0 border-s-4 border-solid border-warning bg-amber-50 p-3.5"><b className="block">Se der errado</b><Text>{guide.wrong}</Text></p>}
        </article>
          : query.trim() ? found.length ? <GuideList label="Resultados" guides={found} pick={setGuide} />
            : <p role="status" className="py-12 text-center">Nenhum guia encontrado.</p>
          : <>
            {here.length > 0 && <GuideList label="Nesta tela" guides={here} pick={setGuide} />}
            {guidesByView(others, views).map(group => <GuideList key={group.label} label={group.label} guides={group.guides} pick={setGuide} />)}
          </>}
      </div>
    </div>
  </Modal>
}

/** Offers the guides of the screens this person opens. Screens without it, such as the Totem, show no help. */
export function HelpProvider({ views, access, account = true, children }: { views: readonly Place[]; access: Access; account?: boolean; children: ReactNode }) {
  const all = openGuides(views, access, account), key = all.map(g => g.id).join()
  const [opened, setOpened] = useState<Opened>()
  const open = useCallback((place: string, guide?: Guide) => setOpened({ place, guide }), [])
  // Live updates render the workspace all the time; the list changes only with the person's access.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ all, open }), [key, open])
  return <HelpContext value={value}>
    {children}
    {opened && <HelpPanel all={all} views={views} start={opened} close={() => setOpened(undefined)} />}
  </HelpContext>
}

const Mark = () => <span aria-hidden="true" className="grid size-7 place-items-center rounded-full border-2 border-solid border-current text-[1rem] leading-none font-bold">?</span>

/**
 * The "?" beside the title of a screen (`place`) or of a dialog where a mistake is costly (`guide`).
 * Not for fields or buttons: fix their label instead. It is absent without a guide this person can use.
 */
export function HelpButton({ place, guide, className = "" }: { place: string; guide?: undefined; className?: string } | { place?: undefined; guide: GuideId; className?: string }) {
  const help = useHelp()
  const here = !help ? [] : guide ? help.all.filter(g => g.id === guide) : guidesAt(help.all, place!)
  if (!help || !here.length) return null
  const only = here.length === 1 ? here[0] : undefined
  return <Button type="button" variant="text" data-help aria-haspopup="dialog" aria-label={only ? "Ajuda: " + only.title : "Ajuda sobre esta tela"}
    className={`size-12 min-w-12 shrink-0 p-0 text-muted print:hidden ${className}`} onClick={() => help.open(place ?? only!.at[0], only)}>
    <Mark />
  </Button>
}

/** Ajuda in the account menu and on fixed screens: every guide, those of the current screen first. */
export function HelpMenuButton({ place, icon }: { place: string; icon?: boolean }) {
  const help = useHelp()
  if (!help?.all.length) return null
  return <Button type="button" aria-haspopup="dialog" aria-label={icon ? "Ajuda" : undefined} className={icon ? "size-12 min-w-12 p-0" : ""} onClick={() => help.open(place)}>
    {icon ? <Mark /> : "Ajuda"}
  </Button>
}
