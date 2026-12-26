import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import { flavourDifferences, joinFlavours, repeatedFlavour, sizeNames, type Lists, type SizeList } from "./flavours"
import { MenuDialog } from "./MenuReviewDialog"
import { Notice } from "./Shell"
import { checkLabel } from "./styles"
import { ChoiceGroup } from "./ui"
import { useStations } from "./useStations"

/** Products already linked are chosen together, since they are one list. */
export type JoinSource = { key: string; sizes: SizeList[] }

/** Joins separate flavour lists. Every difference is decided here, and the result opens in the editor before publishing. */
export default function FlavourJoin({ sources, close, join }: { sources: JoinSource[]; close: () => void; join: (sizes: SizeList[], lists: Lists) => void }) {
  const { stationName } = useStations()
  const [picked, setPicked] = useState(() => sources.filter(s => s.sizes.some(({ item }) => item.availability !== "archived")).map(s => s.key))
  const [choices, setChoices] = useState<ReadonlyMap<string, number | null> | null>(null)
  const sizes = sources.filter(s => picked.includes(s.key)).flatMap(s => s.sizes)
  const names = sizeNames(sizes.map(s => s.item.name))
  const problem = repeatedFlavour(sizes)
  if (choices) {
    const differences = flavourDifferences(sizes, stationName)
    const left = differences.filter(d => !choices.has(d.key)).length
    const list = (positions: number[]) => positions.map(i => names[i]).join(", ")
    return <MenuDialog title="Conferir diferenças" busy={false} close={close} footer={<>
      <Button type="button" onClick={() => setChoices(null)}>Voltar</Button>
      <Button type="button" variant="contained" color="primary" disabled={left > 0} onClick={() => join(sizes, joinFlavours(sizes, choices))}>
        {left ? `Faltam ${left}` : "Continuar"}</Button>
    </>}>
      {!differences.length && <p role="status" className="m-0">Os sabores têm os mesmos ingredientes em todos.</p>}
      {differences.map(({ key, label, missing, recipes }) => <section key={key} aria-label={label} className="grid gap-2 border-0 border-b border-solid border-rule pb-4">
        <h3 className="m-0 text-[1.05rem] font-bold">{label}</h3>
        {missing.length > 0 && <span className="text-muted">Falta em {list(missing)}</span>}
        <ChoiceGroup<string> label={"Receita de " + label} value={!choices.has(key) ? "" : String(choices.get(key))} className="[&>span:first-child]:sr-only"
          change={value => setChoices(new Map(choices).set(key, value === "null" ? null : Number(value)))}
          options={[...recipes.map(r => [String(r.sizes[0]), missing.length && recipes.length === 1 ? "Incluir em todos" : "Como em " + list(r.sizes), { detail: r.text }] as const),
            ...missing.length ? [["null", "Tirar do cardápio"] as const] : []]} />
      </section>)}
    </MenuDialog>
  }
  return <MenuDialog title="Unir sabores" busy={false} close={close} footer={<>
    <Button type="button" onClick={close}>Cancelar</Button>
    <Button type="button" variant="contained" color="primary" disabled={picked.length < 2 || !!problem} onClick={() => setChoices(new Map())}>Conferir diferenças</Button>
  </>}>
    {problem && <Notice severity="error">{problem}</Notice>}
    <div role="group" aria-label="Produtos">
      {sources.map(({ key, sizes }) => <label key={key} className={`${checkLabel} min-h-14 border-0 border-b border-solid border-rule`}>
        <Checkbox color="success" checked={picked.includes(key)} onChange={() => setPicked(picked.includes(key) ? picked.filter(k => k !== key) : [...picked, key])} />
        <span className="font-semibold">{sizes.map(s => s.item.name + (s.item.availability === "archived" ? " (arquivado)" : "")).join(", ")}
          <small className="block font-normal text-muted">{sizes[0].group.label} · {sizes[0].group.options.length} opções</small></span>
      </label>)}
    </div>
  </MenuDialog>
}
