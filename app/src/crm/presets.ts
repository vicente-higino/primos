import { always, everyItem, type Benefit, type Condition, type Promotion } from "./offers.ts"

/** Starting points for a promotion. They are drafts: amounts and items are left for the manager to fill, and nothing is on until published. */
export type Preset = { group: string; name: string; build: () => Promotion }

export const blank = (benefits: Benefit[] = [], part: Partial<Promotion> = {}, ...conditions: Condition[]): Promotion => ({
  text: "", internal: "", trigger: "auto", priority: 0, combine: "together", group: "", limits: {}, ...part, benefits,
  rules: conditions.length ? { all: true, groups: [{ all: true, items: conditions }] } : always,
})
const percent: Benefit = { kind: "percent", percent: 0, of: everyItem }, amount: Benefit = { kind: "amount", cents: 0, of: everyItem }
const buy = (units: number, gets: number, off: number): Benefit => ({ kind: "buyGet", buy: everyItem, units, get: everyItem, gets, percent: off })
const min: Condition = { kind: "subtotal" }
const preset = (group: string, name: string, build: () => Promotion): Preset => ({ group, name, build })

export const presets: Preset[] = [
  preset("Desconto", "Valor fixo acima de um mínimo", () => blank([amount], {}, min)),
  preset("Desconto", "Porcentagem", () => blank([percent])),
  preset("Desconto", "Em produtos escolhidos", () => blank([percent], {}, { kind: "items", of: everyItem })),
  preset("Desconto", "Em uma categoria", () => blank([percent])),
  preset("Desconto", "Por quantidade", () => blank([{ ...percent, minUnits: 4 } as Benefit])),
  preset("Desconto", "Progressivo por valor", () => blank([{ kind: "steps", of: everyItem, by: "cents", steps: [{ from: 0, percent: 0 }, { from: 0, percent: 0 }, { from: 0, percent: 0 }] }])),
  preset("Leve mais", "Compre e ganhe outro item", () => blank([buy(2, 1, 10_000)])),
  preset("Leve mais", "Leve 3, pague 2", () => blank([buy(2, 1, 10_000)])),
  preset("Leve mais", "Segunda unidade com desconto", () => blank([buy(1, 1, 5_000)])),
  preset("Leve mais", "O mais barato sai de graça", () => blank([{ ...buy(1, 1, 10_000), sets: 1 } as Benefit])),
  preset("Leve mais", "Combo com preço fechado", () => blank([{ kind: "bundle", cents: 0, parts: [{ of: everyItem, units: 1 }, { of: everyItem, units: 1 }, { of: everyItem, units: 1 }] }])),
  preset("Leve mais", "Combinação com tamanho, sabor ou opção", () => blank([percent], {}, { kind: "items", of: everyItem })),
  preset("Leve mais", "Adicional grátis", () => blank([{ kind: "option", options: [], of: everyItem, units: 1, percent: 10_000 }])),
  preset("Leve mais", "Tamanho maior pelo preço do menor", () => blank([{ kind: "option", options: [], of: everyItem, units: 1, percent: 10_000 }])),
  preset("Entrega e canal", "Entrega grátis", () => blank([{ kind: "delivery", mode: "free", value: 0 }], {}, { kind: "area", in: [] }, min)),
  preset("Entrega e canal", "Taxa de entrega reduzida", () => blank([{ kind: "delivery", mode: "fixed", value: 0 }], {}, { kind: "area", in: [] })),
  preset("Entrega e canal", "Só para retirada", () => blank([percent], {}, { kind: "type", in: ["Pickup"] })),
  preset("Entrega e canal", "Por forma de pagamento", () => blank([percent], {}, { kind: "method", in: [] })),
  preset("Dia e hora", "Happy hour", () => blank([{ kind: "price", cents: 0, of: everyItem }], {}, { kind: "weekday", in: [] }, { kind: "hours", from: "18:00", to: "20:00" })),
  preset("Dia e hora", "Dia da semana", () => blank([percent], {}, { kind: "weekday", in: [] })),
  preset("Clientes", "Primeira compra", () => blank([percent], { limits: { perCustomer: 1 } }, { kind: "first" })),
  preset("Clientes", "Quem já comprou", () => blank([percent], {}, { kind: "purchases", min: 1 })),
  preset("Clientes", "Aniversário", () => blank([percent], { limits: { perYear: 1 } }, { kind: "birthday", before: 0, after: 7 })),
  preset("Clientes", "Aniversário do cadastro", () => blank([percent], { limits: { perYear: 1 } }, { kind: "anniversary", of: "registration", before: 0, after: 7 })),
  preset("Clientes", "Um segmento de clientes", () => blank([percent], {}, { kind: "segment", in: [] })),
  preset("Clientes", "Um nível de fidelidade", () => blank([percent], {}, { kind: "tier", in: [] })),
  preset("Clientes", "Recuperar quem sumiu", () => blank([percent], { limits: { perCustomer: 1 } }, { kind: "away", days: 60 })),
  preset("Fidelidade", "Pontos em dobro", () => blank([{ kind: "points", factor: 200, bonus: 0 }], {}, { kind: "weekday", in: [] })),
  preset("Fidelidade", "Cashback maior", () => blank([{ kind: "cashback", percent: 0, cents: 0 }])),
  preset("Fidelidade", "Gaste e ganhe um cupom", () => blank([{ kind: "coupon", offerId: 0, days: 30 }], {}, min)),
  preset("Cupom", "Desconto com cupom", () => blank([percent], { trigger: "code" })),
  preset("Cupom", "Quantidade limitada", () => blank([percent], { limits: { total: 0 } })),
]
