import { useState, type FormEvent } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import { publishProduct } from "./api"
import type { Menu } from "./catalog"
import ChannelSwitch, { useChannelView } from "./ChannelSwitch"
import { addPart, editOption, editPart, editPrice, moveTo, newPart, optionStation, published, sizeNames, sizeValues, type Lists, type SizeList } from "./flavours"
import { IngredientCatalog } from "./MenuComposition"
import { copyLabel } from "./menuGroups"
import OptionSelection from "./OptionBulk"
import PartFields from "./PartFields"
import type { Station } from "./domain"
import { modalHeading } from "./styles"
import { money, sourceLabels } from "./ticketLabels"
import { CloseButton, Field, Modal, PlainInput, PlainSelect } from "./ui"
import { useStations } from "./useStations"

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/**
 * The flavours of a pizza in every size at once: names, ingredients and stations are written once, and each size has its
 * price and quantities beside the others. `joined` holds the lists of products that are only now being joined.
 */
export default function FlavourEditor({ sizes, linkId, joined, menu, online, close, hold }: {
  sizes: SizeList[]; linkId: string; joined?: Lists; menu: Menu; online: boolean; close: () => void; /** Called on every change. */ hold: () => void
}) {
  const { stations, stationName } = useStations()
  const [version] = useState(menu.version)
  const [start] = useState<Lists>(() => sizes.map(s => s.group.options))
  const [lists, setLists] = useState<Lists>(joined ?? start)
  const [label, setLabel] = useState(sizes[0].group.label)
  const [selecting, setSelecting] = useState(false)
  const [saving, setSaving] = useState(false)
  const view = useChannelView(lists.flat()), { source } = view, channel = source ? " · " + sourceLabels[source] : ""
  const [error, setError] = useState("")
  const [adding, setAdding] = useState(-1)
  const stale = menu.version !== version
  const names = sizeNames(sizes.map(s => s.item.name)), catalog = menu.ingredients ?? [], primary = sizes[0].item.station
  const count = lists[0].length
  function update(next: Lists) { hold(); setLists(next) }
  function insert(index: number, options: Lists[number]) { update(lists.map((list, size) => [...list.slice(0, index), options[size], ...list.slice(index)])); setAdding(index) }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || selecting || stale || !online) return
    const [{ item, group }, ...others] = sizes
    const options = lists.map(published)
    const standard = group.options.find(o => o.label === group.defaultLabel)?.id
    const defaultLabel = standard && options[0].find(o => o.id === standard)?.label
    setSaving(true)
    setError("")
    try {
      await publishProduct(version, { ...item, groups: item.groups.map(g => g === group ? { ...group, label, linkId, options: options[0], defaultLabel: defaultLabel || undefined } : g),
        groupSizes: others.map((other, i) => ({ productId: other.item.id, linkId, options: sizeValues(options[i + 1]) })) })
      close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível publicar.")
      setSaving(false)
    }
  }
  const edge = "px-[18px] py-2 max-[660px]:px-3 max-[660px]:py-1.5 [@media(max-height:400px)]:py-1"
  return <Modal variant="panel" aria-labelledby="flavour-editor-title" onCancel={event => { if (saving) event.preventDefault(); else close() }}
    className="h-[min(920px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(760px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    <form className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]" onSubmit={save} onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
      <div className={`${modalHeading} ${edge} border-0 border-b border-solid border-rule`}>
        <Typography variant="h2" id="flavour-editor-title" className="[overflow-wrap:anywhere] [@media(max-height:400px)]:text-[1.15rem]">
          Editar grupo<small className="block text-[.9rem] font-normal text-muted">Vinculado · {names.join(", ")}</small>
        </Typography>
        <CloseButton disabled={saving} onClick={close} />
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-[18px] py-3.5 scroll-p-3 max-[660px]:p-3">
        <IngredientCatalog ingredients={catalog}>
          {selecting ? <OptionSelection {...{ source, lists, start, names, catalog, primary, update }} keepOne done={() => setSelecting(false)} /> : <>
            <Field label="Nome do grupo" required value={label} input={{ maxLength: 100 }} onChange={e => { hold(); setLabel(e.target.value) }} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <strong>{count} {count === 1 ? "opção" : "opções"} · preço por metade{channel}</strong>
              <Button type="button" className="min-h-12" onClick={() => setSelecting(true)}>Selecionar</Button>
              <ChannelSwitch lists={lists} view={view} />
            </div>
            {lists[0].map((option, i) => {
              const name = option.label || "Opção " + (i + 1), target = optionStation(option, primary)
              return <section key={option.id ?? "new" + i} aria-label={name} className="my-2.5 grid gap-2 bg-[#f3f5f1] p-2.5">
                <div className="grid grid-cols-[minmax(0,1fr)_48px] gap-2">
                  <PlainInput required label={`Opção ${i + 1}`} placeholder="Nome da opção" value={option.label} autoFocus={adding === i}
                    input={{ maxLength: 100 }} onChange={e => update(editOption(lists, i, { label: e.target.value }))} />
                  <Button type="button" color="error" className="w-12 min-w-12 p-0 text-[1.3rem]" aria-label={"Excluir " + name} disabled={count === 1}
                    onClick={() => { setAdding(-1); update(lists.map(list => list.filter((_, n) => n !== i))) }}>×</Button>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(88px,1fr))] gap-2">
                  {lists.map((list, size) => {
                    const saved = list[i].id && start[size].find(o => o.id === list[i].id)
                    const price = source ? list[i].prices?.[source] : list[i].price, before = saved ? source ? saved.prices?.[source] : saved.price : undefined
                    return <label key={sizes[size].item.id} className="grid content-start gap-1 text-[.85rem]">{names[size]} (R$)
                      <PlainInput required={!source} type="number" label={`Preço ${name} · ${names[size]}${channel}`} value={price === undefined || Number.isNaN(price) ? "" : price} placeholder={source && !Number.isNaN(list[i].price) ? money(list[i].price) : undefined}
                        input={{ inputMode: "decimal", min: 0, max: 99999, step: "0.01" }} onChange={e => update(editPrice(lists, size, i, e.target.value === "" ? NaN : Number(e.target.value), source))} />
                      {typeof before === "number" && before !== price && <small className="text-muted">Antes {money(before)}</small>}
                    </label>
                  })}
                </div>
                <details>
                  <summary className="min-h-12 cursor-pointer py-3 text-[.94rem] font-[650] text-ok [overflow-wrap:anywhere]">{stationName(target)} · Receita e destino ({option.parts.length})</summary>
                  <PlainSelect fullWidth label={"Estação de " + name} value={target} onChange={e => update(lists.map(list => list.map((o, n) => n === i ? moveTo(o, e.target.value as Station, primary) : o)))}>
                    {!stations.includes(target) && <option value={target} disabled>{stationName(target)} · Arquivada</option>}
                    {stations.map(s => <option key={s} value={s}>{stationName(s)}</option>)}
                  </PlainSelect>
                  {option.parts.map((_, n) => <PartFields key={n} parts={lists.map(list => list[i].parts[n])} names={names} start={start} catalog={catalog} label={"Ingrediente " + (n + 1)}
                    change={parts => update(editPart(lists, i, n, () => parts))} remove={() => update(editPart(lists, i, n))} />)}
                  <Button type="button" className="min-h-12" onClick={() => update(addPart(lists, i, newPart(lists, target, start)))}>+ Ingrediente</Button>
                  <div className="mt-2 flex flex-wrap gap-2 border-0 border-t border-solid border-rule pt-2">
                    <Button type="button" className="min-h-12 min-w-12 text-[1.2rem]" aria-label={"Subir " + name} disabled={i === 0} onClick={() => { setAdding(-1); update(lists.map(list => move(list, i, i - 1))) }}>↑</Button>
                    <Button type="button" className="min-h-12 min-w-12 text-[1.2rem]" aria-label={"Descer " + name} disabled={i === count - 1} onClick={() => { setAdding(-1); update(lists.map(list => move(list, i, i + 1))) }}>↓</Button>
                    <Button type="button" className="min-h-12" aria-label={"Duplicar " + name} onClick={() => {
                      const copy = copyLabel(option.label, lists[0].map(o => o.label))
                      insert(i + 1, lists.map(list => { const { id: _id, stockOut: _s, ...o } = list[i]; return { ...o, label: copy } }))
                    }}>Duplicar</Button>
                  </div>
                </details>
              </section>
            })}
            <Button type="button" className="min-h-12" onClick={() => insert(count, lists.map(() => ({ label: "", price: NaN, station: optionStation(lists[0][0], primary), parts: [] })))}>+ Opção</Button>
          </>}
        </IngredientCatalog>
      </div>
      <div className={`${edge} max-h-[32dvh] overflow-auto border-0 border-t border-solid border-rule`}>
        {(error || stale || !online) && <p className="text-danger" role="alert">{!online ? "Servidor indisponível" : stale ? "O cardápio mudou. Feche e reabra o grupo." : error}</p>}
        <div className="flex justify-end">
          <Button type="submit" variant="contained" color="primary" className="max-[660px]:px-2.5" disabled={saving || selecting || stale || !online}>{saving ? "Publicando…" : "Publicar alterações"}</Button>
        </div>
      </div>
    </form>
  </Modal>
}
