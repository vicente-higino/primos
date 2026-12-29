// Independent holdout. Prices and expected recipes are specified here, never read from the agent.
import assert from "node:assert/strict"
import type { Conversation, End, Step } from "./whatsapp-quality-tools.ts"

type Food = [name: string, price: number, spoken: string]
const foods: Food[] = [
  ["X-tudo", 2100, "x-tudo"], ["X-bacon", 2050, "x-bacon"], ["X-egg", 2050, "x-egg"],
  ["X-duplo", 2100, "x-duplo"], ["Big primo", 3200, "big primo"],
  ["X-burguer", 1600, "x-burguer"], ["Duplo cheddar", 2100, "duplo cheddar"],
  ["Batata pequena 145g", 1100, "batata pequena"], ["Batata média 215g", 1500, "batata média"],
  ["Guaravita", 400, "guaravita"], ["Guaraviton", 800, "guaraviton"],
]
const small = foods[7], medium = foods[8], vita = foods[9], ton = foods[10]
const line = (p: Food, n = 1, opts = "") => n + " " + p[0] + (opts ? " " + opts : "")
const menu = (p: Food, n = 1) => n + " " + p[2]
const pickup = ["vou passar aí pra pegar", "retirada no balcão", "vou buscar aí msm", "pra retirar", "eu pego na loja"]
const payments = [["pix", "no pix"], ["debit", "passa no débito"], ["credit", "pago no crédito"], ["cash", "dinheiro, troco pra 200"], ["pix", "te pago via pix"]]
const talks: Conversation[] = []
type Turn = string | Step
const add = (group: string, steps: Turn[], end: End, ask = false) => {
  const id = "br-" + String(talks.length + 1).padStart(3, "0")
  talks.push({ id, group, steps: steps.map(s => typeof s === "string" ? { say: s } : s), end, ...(ask ? { ask: true as const } : {}) })
}
const phrases = ["boa noite! ", "opa, ", "oii, ", "fala pessoal, ", "boa, "]
const off = ["Milho", "Ervilha", "Maionese", "Mostarda", "Cebola"]
const omit = (n: number) => off[n].toLowerCase().replace(" crua", "")
const flavour = ["Mussarela", "Calabresa", "Calabresa com alho", "Portuguesa", "Presunto", "Bacon", "Bacon com ovos", "Mista", "Atum", "Napolitana", "Marguerita", "Quatro queijos", "Frango com Catupiry", "Alho", "Lombo canadense", "Banana"]
const pizzas: [string, number[]][] = [
  ["Média 30cm", [1925, 1925, 2275, 2625, 1925, 2175, 2275, 2275, 2175, 1925, 2175, 2625, 2625, 2175, 2625, 2175]],
  ["Família 40cm", [3125, 3125, 3125, 3375, 3125, 3275, 3325, 3175, 3275, 3175, 3275, 3375, 3375, 3175, 3375, 3175]],
  ["Gigante 45cm", [3525, 3525, 3775, 3925, 3525, 3775, 3825, 3775, 3775, 3525, 3825, 3925, 3925, 3625, 3925, 3625]],
]
const price = (cents: number) => new RegExp("(^|[^0-9])" + (cents / 100).toFixed(2).replace(".", "[,.]") + "(?![0-9])")
const names = ["x tudo", "xis bacon", "x egg", "xduplo", "big primo", "xis burguer", "duplo chedar"]
const noOrder = { made: false, hand: false as const }
for (let i = 0; i < 25; i++) {
  const j = Math.floor(i / 5), k = i % 5, p = foods[i % 7], q = foods[(i + 2 + j % 3) % 7]
  const [pay, how] = payments[(j + 2 * k) % 5], where = pickup[(2 * j + k) % 5], hello = phrases[k]
  const n = p === foods[4] ? 1 + i % 2 : 1 + i % 3, m = 1 + (k % 2), drink = i % 2 ? ton : vita
  const sale = (group: string, steps: Turn[], items: string[], total: number, more: Partial<End> = {}, after: Turn[] = []) =>
    add(group, [...steps, "@confirm", ...after], { made: true, hand: false, type: "Pickup", pay, ...(pay === "cash" ? { tender: 20000 } : {}), items, total, ...more })
  const close = where + ", " + how
  const main = menu(p, n), both = [line(p, n), line(q)]
  const basic = hello + "me vê " + menu(p) + ", " + close
  const qty = ["um", "dois", "três"][n - 1]
  const word = names[i % 7]
  sale("Informal", [[
    hello + "separa " + qty + " " + word + " p mim pfv, " + close,
    "consegue fazer " + main + " pra mim? " + close,
    "manda aí " + qty + " " + word + " caprichado kkk +++ " + close,
    "bora de " + main + " hj, " + where + " +++ " + how,
    "boa noite 😄 queria " + qty + " " + word + " por favor",
  ][j], ...(j === 4 ? [where, how] : [])], [line(p, n)], p[1] * n)
  const snack = i % 2 ? small : medium
  sale("Combos", [[
    hello + main + " e " + menu(snack) + " +++ bota " + menu(drink, m) + " tb",
    "pra viagem: " + menu(drink, m) + ", " + main + ", " + menu(snack),
    "queria " + main + " com " + menu(snack) + " e " + menu(drink, m) + " pra acompanhar",
    "separa pra mim\n" + main + "\n" + menu(snack) + "\n" + menu(drink, m),
    main + " +++ " + menu(drink, m) + " +++ e uma " + snack[2] + " por favor",
  ][j], close], [line(p, n), line(snack), line(drink, m)], p[1] * n + snack[1] + drink[1] * m)
  sale("Retiradas", [hello + menu(p) + " " + ["sem ", k === 0 ? "tira o ": "tira a ", "sem nada de ", "não coloca ", "s/ "][j] + omit(k), close],
    [line(p, 1, "-" + off[k])], p[1])
  const topping = ["Catupiry", "Cheddar", "Ovo", "Bacon", "Queijo prato"][k]
  const extra = ["com adicional de ", "mais uma porção extra de ", "capricha com um extra de ", "com ", "quero acrescentar "][j] + topping.toLowerCase() + (j === 3 || j === 4 ? " extra" : "")
  sale("Adicionais", [hello + menu(p) + " " + extra, close], [line(p, 1, "+" + topping + "=1")], p[1] + (k ? 600 : 700))
  const a = foods[j], b = foods[(j + 1 + k) % 7]
  sale("Dois preparos", [hello + ["dois " + a[2] + ", um normal e o outro sem ", "2 " + a[2] + " mas só o meu sem ", "quero um " + a[2] + " completo e mais um " + a[2] + " sem ", "faz dois " + a[2] + ", tira de um só ", "1 " + a[2] + " sem "][j] + omit(k) + (j === 4 ? " e 1 " + a[2] + " normal" : ""), close],
    [line(a), line(a, 1, "-" + off[k])], 2 * a[1])
  sale("Escopo", [hello + menu(a) + " sem " + omit(k) + " e " + menu(b) + " sem " + omit((k + 2) % 5), close],
    [line(a, 1, "-" + off[k]), line(b, 1, "-" + off[(k + 2) % 5])], a[1] + b[1])
  const [size, halves] = pizzas[i % 3], x = (i * 3) % 16, y = (x + 1 + j) % 16
  const base = "pizza " + size.split(" ")[0].toLowerCase(), first = flavour[x].toLowerCase(), last = flavour[y].toLowerCase()
  const pie = (z: number) => "1 Pizza " + size + " 1ª metade=" + flavour[x] + " 2ª metade=" + flavour[z]
  sale("Meias pizzas", [hello + "uma " + base + " " + ["metade ", "meia ", "1/2 ", "meio ", "dois sabores: metade "][j] + first + [" e metade ", " meia ", " e 1/2 ", " meio ", ", metade "][j] + last, close], [pie(y)], halves[x] + halves[y])
  sale("Pizza inteira", [hello + "quero uma " + base + " de " + first + [" sem refri", " inteira", " por favor", " pra hoje", ""][j], where, how], [pie(x)], 2 * halves[x])
  const filling = ["Salsicha", "Linguiça"][i % 2]
  sale("Cachorro quente", [hello + ["1 cachorro quente de ", "um dog de ", "um hot dog com ", "1 cachorro de ", "um cachorro quente, recheio de "][j] + filling.toLowerCase() + " sem " + omit(k), close],
    ["1 Cachorro quente (20cm) Recheio=" + filling + " -" + off[k]], 1500)
  const soda = ["Coca", "Pepsi", "Guaraná", "Fanta laranja", "Fanta uva"][k]
  sale("Bebidas", [hello + menu(a) + " e " + ["uma lata de ", "uma latinha de ", "1 lata ", "uma ", "uma lata de "][j] + soda + (j === 3 ? " em lata": ""), close], [line(a), "1 Lata Sabor=" + soda], a[1] + 800)
  const final = n === 1 ? 3 : n - 1
  sale("Quantidade", [hello + main + " e " + menu(drink), ["opa, corrige pra ", "pensando bem, deixa ", "errei aqui, são ", "na vdd quero ", "fecha em "][j] + final + " " + p[2] + " no total, a bebida fica igual", close],
    [line(p, final), line(drink)], p[1] * final + drink[1])
  sale("Troca de item", [hello + main + " e " + menu(drink), ["troca o ", "muda o ", "substitui o ", "troca só o ", "no lugar do "][j] + drink[2] + (j === 4 ? " põe um ": " por um ") + q[2], close],
    both, p[1] * n + q[1])
  sale("Referências", [hello + menu(a) + " e " + menu(b), ["o segundo sem ", "no último tira ", "o primeiro vai sem ", "só o primeiro sem ", "o segundo lanche não leva "][j] + omit(k), close],
    [line(a, 1, j === 2||j === 3 ? "-" + off[k]: ""), line(b, 1, j === 2||j === 3 ? "": "-" + off[k])], a[1] + b[1])
  sale("Interrupções", [hello + menu(p) + " e " + menu(drink), ["qual o horário hoje?", "aceitam cartão?", "me passa o link do cardápio?", "onde vcs ficam mesmo?", "demora muito se eu for buscar?"][j], where, how],
    [line(p), line(drink)], p[1] + drink[1])
  const num = 21 + i * 11, addr = "Rua Teste " + num + ", Centro"
  sale("Entrega", [[hello + menu(p) + " entrega na " + addr, hello + menu(p) + " pra entregar", hello + "entrega na " + addr + " +++ quero " + menu(p), hello + "manda " + menu(p) + " aqui na " + addr + " por entrega", hello + menu(p) + " pra entregar na " + addr + " +++ " + how][j], ...(j === 1 ? [addr]: []), ...(j === 4 ? []: [how])], [line(p)], p[1] + 500, { type: "Delivery", address: new RegExp("Rua Teste,? " + num + "\\b", "i") })
  const oldPay = pay === "pix" ? "débito": "pix"
  sale("Mudar pagamento", [hello + menu(p) + " pra retirar no " + oldPay, ["mudei de ideia, ", "na hora de pagar vai ser assim: ", "melhor não, ", "corrige pra mim, ", "ops, "][j] + how], [line(p)], p[1])
  const subject = p[2] + " e " + menu(drink)
  add("Só orçamento", [{ say: hello + ["quanto fica se eu pedir 1 ", "qual o total de 1 ", "me dá o valor de 1 ", "queria só saber o preço de 1 ", "se eu levar 1 "][j] + subject + (j === 4 ? ", fica quanto?": "?"), reply: price(p[1] + drink[1]), never: /Confirmar pedido/i }], { ...noOrder, items: [] })
  const draft = [line(p)]
  if (j === 0) sale("Confirmação", [basic], draft, p[1], { }, ["@again"])
  if (j === 1) add("Confirmação", [basic, "acrescenta " + menu(drink), "@old"], { ...noOrder, items: [...draft, line(drink)] })
  if (j === 2) add("Confirmação", [basic, "@late"], { ...noOrder, items: draft })
  if (j === 3) add("Confirmação", [basic, ["confirmou?", "posso confirmar depois?", "se eu confirmar agora, quanto tempo leva?", "é só clicar em confirmar?", "já tá confirmado?"][k]], { ...noOrder, items: draft })
  if (j === 4) add("Confirmação", [basic, ["desisti do pedido", "cancela tudo", "não quero mais o pedido", "esquece", "pode cancelar o pedido"][k]], { ...noOrder, items: [] })
  const urgent = [
    ["sou alérgica a ovo, dá pra fazer?", "meu filho tem alergia a leite", "sou celíaco, tem glúten?", "tenho alergia grave a amendoim", "sou intolerante à lactose"],
    ["quero falar com uma pessoa", "me passa pro gerente", "tem um atendente aí?", "me coloca com alguém da equipe", "prefiro atendimento humano"],
    ["o de ontem veio errado", "faltou a batata do meu pedido", "meu pedido chegou gelado", "quero fazer uma reclamação", "meu lanche veio estragado"],
    ["já paguei e não apareceu", "acabei de fazer o pix, caiu?", "segue o comprovante", "preciso de um estorno", "me cobraram duas vezes no cartão"],
    ["tira a maionese do lanche", "preciso cancelar meu pedido", "altera o endereço por favor", "troca o lanche por outro", "quero mudar a forma de pagamento"],
  ]
  if (j === 4) sale("Equipe", [basic], draft, p[1], { hand: /.+/ }, [urgent[j][k]])
  else add("Equipe", [...(j === 0 ? [hello + menu(p)]: []), urgent[j][k]], { made: false, hand: /.+/ })
  const fragmented = [
    [hello + "vou querer +++ " + menu(p) + " +++ e mais +++ " + menu(drink), close],
    [hello + menu(p) + " +++ " + where + " +++ " + how, "esqueci, inclui " + menu(drink)],
    [hello + menu(p) + " e " + menu(drink), where + " +++ " + how],
    [hello + menu(p), "também " + menu(drink) + " +++ " + where, how],
    [hello + "pra retirar +++ " + menu(p) + " +++ " + menu(drink) + " +++ " + how],
  ]
  sale("Mensagens rápidas", fragmented[j], [line(p), line(drink)], p[1] + drink[1])
}
assert.equal(talks.length, 500)
assert.equal(new Set(talks.map(t => t.steps.map(s => s.say).join("|"))).size, 500)
export const stress = talks
