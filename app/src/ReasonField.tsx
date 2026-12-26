import { Field, FilterButton, FilterGroup } from "./ui"

export const failReasons = ["Cliente ausente", "Endereço não encontrado", "Não atende o telefone", "Cliente recusou"]
export const returnReasons = ["Devolvido à loja", "Vai sair de novo", "Cliente cancelou"]

/** Common reasons as buttons that fill the field below, which stays free to type in. */
export default function ReasonField({ label = "Motivo", reasons, value, change, limit = 240 }: { label?: string; reasons: readonly string[]; value: string; change: (value: string) => void; limit?: number }) {
  return <div className="grid w-full gap-2.5">
    <FilterGroup label={"Opções · " + label} className="[&>button]:min-h-12 [&>button]:flex-[1_1_7.5rem]">
      {reasons.map(reason => <FilterButton key={reason} type="button" pressed={value === reason} onClick={() => change(reason)}>{reason}</FilterButton>)}
    </FilterGroup>
    <Field label={label} required value={value} input={{ maxLength: limit, enterKeyHint: "done" }} onChange={e => change(e.target.value)} />
  </div>
}
