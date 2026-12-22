// All amounts are integer centavos. Each day's stock costs are rounded after summing decimal movements.
export type Figures = {
  receipts: number; gross: number; refunds: number; cash: number; pix: number; card: number
  ingredients: number; waste: number; couriers: number
  uncosted: number; unrated: number; withoutStock: number
}
export type FinanceDay = Figures & { day: string }
/** What one courier earned in the period, in centavos. Unrated deliveries had no Valor por entrega. */
export type CourierPay = { id: number; name: string; deliveries: number; pay: number; unrated: number }
export type FinanceReport = { from: string; to: string; days: FinanceDay[]; couriers: CourierPay[] }

export function financialDate(clock: number) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(clock)
}

export function validPeriod(from: string, to: string, today: string) {
  return from >= "2020-01-01" && from <= to && to <= today && Date.parse(to) - Date.parse(from) < 366 * 86400000
}

export function sumDays(days: FinanceDay[]): Figures {
  const total: Figures = { receipts: 0, gross: 0, refunds: 0, cash: 0, pix: 0, card: 0,
    ingredients: 0, waste: 0, couriers: 0, uncosted: 0, unrated: 0, withoutStock: 0 }
  for (const day of days) {
    for (const key of Object.keys(total) as (keyof Figures)[]) total[key] += day[key]
  }
  return total
}

export const net = (row: Figures) => row.gross - row.refunds
export const costs = (row: Figures) => row.ingredients + row.waste + row.couriers
export const contribution = (row: Figures) => net(row) - costs(row)
export const dateLabel = (day: string) => day.split("-").reverse().join("/")

export function financeCsv(days: FinanceDay[]) {
  const title = "Data;Recebimentos;Bruto;Devoluções;Líquido;Dinheiro;Pix;Cartão;Insumos;Perdas;Motoboys;Resultado parcial;Pedidos sem consumo;Movimentos sem custo;Entregas sem valor"
  const rows = days.map(d => {
    const amounts = [d.gross, d.refunds, net(d), d.cash, d.pix, d.card, d.ingredients, d.waste, d.couriers, contribution(d)]
    return [dateLabel(d.day), d.receipts, ...amounts.map(n => (n / 100).toFixed(2).replace(".", ",")),
      d.withoutStock, d.uncosted, d.unrated].join(";")
  })
  return "\uFEFF" + [title, ...rows].join("\r\n")
}
