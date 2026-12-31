import assert from "node:assert/strict"
import type { MenuItem, Option } from "../src/catalog.ts"
import { sellable, type Decision } from "../server/messaging/live/model.ts"
import { brief } from "../server/messaging/live/second.ts"

/**
 * How the written conversations say what an order should be: "1T-Cebola+Bacon 2lc:Coca" is an X-tudo without onion and with
 * extra bacon, and two cans of Coca. The price is worked out here from the menu, and never by the agent.
 */
export const codes: Record<string, string> = { T: "X-tudo", B: "X-bacon", E: "X-egg", D: "X-duplo", G: "Big primo", Q: "X-burguer", C: "Duplo cheddar", H: "Hambúrguer", M: "Pizza Média 30cm", F: "Pizza Família 40cm", GG: "Pizza Gigante 45cm",
  ga: "Guaravita", gt: "Guaraviton", lc: "Lata", ag: "Água mineral", rf: "Refrigerante 2l ou 1,5l", bp: "Batata pequena 145g", bm: "Batata média 210g", bg: "Batata grande 460g", dog: "Cachorro quente (20cm)", mq: "Misto quente", pc: "Primo Chicken", it: "Ice Tea 300ml", bb: "Big Batata Primo 660g", S: "Pizza doce Média 30cm", ho: "H2oh", hl: "Halls", td: "Trident" }
const meats: Record<string, string> = { H: "Hambúrguer", Fr: "Hambúrguer de frango", Pi: "Hambúrguer de picanha" }
const price = (o: Option) => Math.round((o.prices?.WhatsApp ?? o.price) * 100)
export const counted = (g: MenuItem["groups"][number]) => !g.halves && (g.max ?? 1) > 1 && !!g.defaultLabel

/** The order as the kitchen should get it, and what it costs, worked out here and not by the agent. */
export function expected(order: string, menu: MenuItem[]) {
  let total = 0
  const items = (order.match(/\d+(?:GG|dog|[a-z]{2}|[A-Z]).*?(?= \d+(?:GG|dog|ga|gt|lc|ag|rf|bp|bm|bg|mq|pc|it|bb|ho|hl|td|[TBEDGQCHMFS])|$)/g) ?? []).map(part => {
    const [, count, code, rest] = /^(\d+)(GG|dog|[a-z]{2}|[A-Z])(.*)$/.exec(part)!, name = codes[code], p = menu.find(i => i.name === name)
    assert.ok(p, "not on the menu: " + name)
    const chosen = /^:([^+@-]+)/.exec(rest)?.[1].trim().replace("~", "-"), off = [...rest.matchAll(/-([^-+@:]+)/g)].map(m => m[1].trim()), plus = [...rest.matchAll(/\+([^-+@:]+)/g)].map(m => m[1].trim()), meat = /@(\w+)/.exec(rest)?.[1]
    let cents = Math.round((p.prices?.WhatsApp ?? p.base) * 100), line = count + " " + p.name
    for (const n of off) { const known = p.removable.find(r => r === n || r.startsWith(n + " ")) ?? p.groups.flatMap(g => g.options.flatMap(o => o.parts)).find(x => x.removable && x.name === n)?.name; assert.ok(known, name + " has no " + n); line += " -" + known }
    for (const n of plus.filter(n => n !== "g")) { const e = p.extras.find(x => x.label === n); assert.ok(e, name + " has no add-on " + n); const pizza = p.groups.some(g => g.halves); cents += price(e) * (pizza ? 2 : 1); line += ` +${n}=${pizza ? "inteira" : 1}` }
    for (const g of p.groups) {
      const find = (label: string) => { const o = g.options.find(x => x.label === label); assert.ok(o, `${name} · ${g.label} has no ${label}`); return o }
      if (g.halves) { const [a, b = a] = chosen!.split("/"); cents += price(find(a)) + price(find(b)); line += ` 1ª metade=${a} 2ª metade=${b}` }
      else if (g.min === 0) { if (plus.includes("g")) { cents += price(g.options[0]); line += ` #${g.options[0].id}=1` } }
      else if (counted(g)) {
        const min = g.min ?? 1, soda = /^sem /i.test(g.defaultLabel!)
        const want: [Option, number][] = soda ? plus.includes("g") ? [[g.options.find(o => o.label !== g.defaultLabel)!, 1]] : [[find(g.defaultLabel!), min]]
          : !meat ? [[find(g.defaultLabel!), min]] : /\d/.test(meat) ? [...meat.matchAll(/([A-Z][a-z]?)(\d)/g)].map(m => [find(meats[m[1]]), Number(m[2])]) : [[find(meats[meat]), min]]
        for (const [o, n] of want) { cents += price(o) * n; line += ` #${o.id}=${n}` }
        cents += Math.max(0, want.reduce((sum, [, n]) => sum + n, 0) - min) * Math.round((g.extraPrice ?? 0) * 100)
      } else if (chosen) { cents += price(find(chosen)); line += ` ${g.label}=${chosen}` }
      else if (g.options.length === 1) { cents += price(g.options[0]); line += ` ${g.label}=${g.options[0].label}` }
      else assert.fail(`${name} needs ${g.label}`)
    }
    total += cents * Number(count)
    return line
  })
  assert.ok(items.length || !order, order)
  return { items, total }
}

/** What a model would answer that understood everything, or that lost or misplaced one thing. The server must get it right, or ask. */
export const harms = ["certo", "sem retirada", "sem adicional", "adicional trocado", "sem carne", "retirada a mais"] as const
export type Harm = typeof harms[number]
export function formOf(items: string[], menu: MenuItem[], harm: Harm): Partial<Decision> | null {
  let harmed = harm === "certo"
  const edits = items.map(line => {
    const p = menu.filter(i => line.replace(/^\d+ /, "").startsWith(i.name)).sort((x, y) => y.name.length - x.name.length)[0], rest = line.slice(line.indexOf(p.name) + p.name.length)
    let without = [...rest.matchAll(/ -(.+?)(?= [-+#]| [^ ]+ metade=| [^ =]+=|$)/g)].map(m => m[1]), extras = [...rest.matchAll(/ \+(.+?)=(\w+)/g)].map(m => ({ extra: p.extras.findIndex(e => e.label === m[1]) + 1, quantity: 1, half: "both" as const }))
    let choices = p.groups.flatMap((g, i) => {
      const one = (label: string, half: "both" | "first" | "second" = "both", quantity = 1) => ({ group: i + 1, option: g.options.findIndex(o => o.label === label) + 1, quantity, half })
      if (g.halves) { const [x, y] = [/1ª metade=(.+?) 2ª metade=/.exec(rest)![1], /2ª metade=(.+?)(?= #|$)/.exec(rest)![1]]; return x === y ? [one(x)] : [one(x, "first"), one(y, "second")] }
      if ((g.max ?? 1) > 1) return g.options.flatMap(o => { const n = new RegExp("#" + o.id + "=(\\d+)").exec(rest); return n ? [one(o.label, "both", Number(n[1]))] : [] })
      const chosen = g.options.filter(o => rest.includes(" " + g.label + "=" + o.label)).sort((x, y) => y.label.length - x.label.length)[0]; return chosen ? [one(chosen.label)] : []
    })
    if (harm === "sem retirada" && without.length) { without = without.slice(1); harmed = true }
    if (harm === "sem adicional" && extras.length) { extras = extras.slice(1); harmed = true }
    if (harm === "adicional trocado" && extras.length) { extras = extras.map(e => ({ ...e, extra: e.extra % p.extras.length + 1 })); harmed = true }
    if (harm === "sem carne") { const left = choices.filter(c => !counted(p.groups[c.group - 1]) || p.groups[c.group - 1].options[c.option - 1].label === p.groups[c.group - 1].defaultLabel); if (left.length < choices.length) harmed = true; choices = left }
    if (harm === "retirada a mais" && p.removable.length && !without.includes("Milho") && p.removable.includes("Milho")) { without = [...without, "Milho"]; harmed = true }
    return { op: "add" as const, line: null, product: sellable(menu).findIndex(i => i.id === p.id) + 1, quantity: Number(/^\d+/.exec(line)![0]), without, choices, extras, note: null }
  })
  return harmed ? { edits } : null
}


export const types = ["retirada", "vou buscar", "eu passo aí pra pegar", "retiro no balcão"]
export const pays: [string, string][] = [["no pix", "pix"], ["débito", "debit"], ["cartão de crédito", "credit"], ["pix", "pix"]]
/** Somebody who knows what they want and answers what is asked. They confirm whatever summary they get, so a mistake shows. */
export function customer(i: number, order: string, delivery: boolean, items: string[] = [], menu: MenuItem[] = [], /** What they say when asked, instead of one of the usual answers. */ own: { pay?: string; address?: string; change?: string } = {}) {
  const parts = (l: string) => l.split(" · ").map(x => x.trim().toLowerCase()), sum = (all: string[][]) => { const n = new Map<string, number>(); for (const [first, ...more] of all) { const [, count, name] = /^(\d+)× (.*)$/.exec(first)!, key = [name, ...more.sort()].join("|"); n.set(key, (n.get(key) ?? 0) + Number(count)) } return JSON.stringify([...n].sort()) }
  const wanted = sum(items.map(line => { const [, count, rest] = /^(\d+) (.*)$/.exec(line)!, p = menu.filter(x => rest.startsWith(x.name)).sort((x, y) => y.name.length - x.name.length)[0], changes: Record<string, string> = {}, tail = rest.slice(p.name.length)
    for (const m of tail.matchAll(/ -(.+?)(?= [-+#]| [12]ª metade=| [^ =]+=|$)/g)) changes["-" + m[1]] = "remove"
    for (const m of tail.matchAll(/ (\+[^=]+|#[^ =]+)=(\w+)/g)) changes[m[1]] = m[2]
    for (const g of p.groups) if (g.halves) { changes["1ª metade"] = /1ª metade=(.+?) 2ª metade=/.exec(tail)![1]; changes["2ª metade"] = /2ª metade=(.+?)(?= #|$)/.exec(tail)![1] } else { const o = g.options.find(x => tail.includes(" " + g.label + "=" + x.label)); if (o) changes[g.label] = o.label }
    return parts(brief({ id: "", productId: p.id, name: p.name, quantity: Number(count), changes }, menu)) }))
  let nudges = 0
  const has = (word: string) => order.toLowerCase().includes(word.toLowerCase())
  return (reply: string, count: number, last?: string): string | undefined => {
    if (!reply || count > 9) return
    // Asked to send it again, a person does, once.
    if (/Pode mandar de novo/.test(reply)) return nudges++ < 1 ? last : undefined
    const pair = /\*Opção 1\*\n([\s\S]+?)\n\n\*Opção 2\*\n([\s\S]+?)(?:\n\[|$)/.exec(reply)
    if (pair) { const at = [pair[1], pair[2]].findIndex(block => sum(block.split("\n").filter(l => l.startsWith("• ")).map(l => parts(l.slice(2)))) === wanted); return at < 0 ? "Nenhuma das duas" : "Opção " + (at + 1) }
    const guess = /Entendi assim:\n([\s\S]+?)\n\nEstá certo\?/.exec(reply)
    if (guess) return sum(guess[1].split("\n").map(l => parts(l.slice(2)))) === wanted ? "Isso mesmo" : "Não é isso"
    if (/entrega ou retirada\?/.test(reply)) return delivery ? "entrega" : types[i % 4]
    if (/endereço da entrega/.test(reply)) return own.address ?? `Rua Teste ${20 + i}, Centro`
    if (/Como vai pagar/.test(reply)) return own.pay ?? pays[i % 4][0]
    if (/Precisa de troco/.test(reply)) return own.change ?? "sem troco"
    if (/falta escolher (sabor|recheio|tamanho|cobertura)\./i.test(reply)) { const wanted = [...order.matchAll(/(?:lc|rf|dog|ag|bg):([^+@-]+?)(?= \d|[+@-]|$)/g)].map(m => m[1].trim().replace("~", "-")).filter(o => reply.includes(o)); if (wanted.length) return wanted.at(-1)!.toLowerCase() }
    if (/falta escolher refrigerante/i.test(reply)) return order.includes("+g") ? "com o guaraná" : "sem refri"
    if (/falta escolher carne/i.test(reply)) return /@Fr$|@Fr /.test(order) ? "de frango" : /@Pi/.test(order) ? "de picanha" : "a normal"
    if (/Qual deles: .*Pizza/.test(reply)) return /GG:/.test(order) ? "a gigante" : /F:/.test(order) ? "família" : "média"
    const flavours = /você prefere\?\n1\. (.+)\n2\. (.+)/.exec(reply)
    if (flavours) return has(flavours[1].replace(" e ", "/")) ? "Primeira opção" : has(flavours[2].replace(" e ", "/")) ? "Segunda opção" : undefined
    const units = /Quantas unidades de (.+?) você quer ao todo/.exec(reply)
    if (units) { const code = Object.entries(codes).find(([, name]) => name === units[1])?.[0]; return String([...order.matchAll(/(\d+)(GG|dog|[a-z]{2}|[A-Z])/g)].filter(m => m[2] === code).reduce((sum, m) => sum + Number(m[1]), 0)) }
    const with_ = /com ou sem (.+?)\?/.exec(reply)
    if (with_) return (has("-" + with_[1]) ? "sem " : "com ") + with_[1]
    if (/só com .* ou completo\?/.test(reply)) return order.split("-").length > 5 ? "só com isso" : "completo"
    if (/^É .+ que você quer\?/m.test(reply)) return "isso"
    const readings = /você quer\?\n1\. (.+)\n2\. (.+)/.exec(reply)
    if (readings) { const wants = (title: string) => /frango/.test(title) ? /@\w*Fr/.test(order) : /picanha/.test(title) ? /@\w*Pi/.test(order) : /^\d× Hamb/.test(title) ? order.includes("@H" + title[0]) : /^Hamb/.test(title) ? !order.includes("@") : has(title); return wants(readings[1]) ? "Primeira opção" : wants(readings[2]) ? "Segunda opção" : undefined }
    if (/^Faltou incluir/.test(reply)) return "Não incluir"
    const extra_ = /prefere incluir \d+× (.+?) extra/.exec(reply)
    if (extra_) return has("+" + extra_[1]) ? "Incluir adicional" : "Sem adicional"
    if (/^Não encontrei .*Quer (escolher outra opção|algum)\?/ms.test(reply)) return "só isso mesmo"
    const kept = /\[(Manter \d+)\]/.exec(reply)
    if (kept) return kept[1]
    const which = /Qual deles: (.+)\?/.exec(reply)?.[1].split(/, | ou /).find(name => [...order.matchAll(/\d+(GG|dog|[a-z]{2}|[A-Z])/g)].some(m => codes[m[1]] === name))
    if (which) return which
    if (/dá para acrescentar/.test(reply)) return [...order.matchAll(/\+([^-+@: ]+)/g)].map(m => m[1].toLowerCase()).join(" e ") || "nada"
    if (/dá para tirar/.test(reply)) return [...order.matchAll(/-([^-+@:]+?)(?= \d|[-+@]|$)/g)].map(m => m[1].toLowerCase()).join(" e ") || "nada"
    // An answer that asks nothing back leaves the summary open.
    if (!reply.includes("?") && nudges++ < 1) return "pode confirmar"
  }
}
