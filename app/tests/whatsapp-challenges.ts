import { add, drop, set, type Conversation, type End, type Form, type Step } from "./whatsapp-quality-tools.ts"

/**
 * Fictional conversations written on 2026-12-29 for what is hard: memory, corrections, how people really write and what goes
 * wrong. `model` stands in for the real model, with a likely answer, or a likely mistake where `slip` says so. So this
 * measures the server. Only a paid run measures the model.
 */
/** What a good model makes of short answers, for versions of the server that still ask it. */
const usual: Record<string, Form> = {
  "vou pegar ai": { type: "Pickup" }, "é pra viagem, eu busco": { type: "Pickup" }, "busco ai": { type: "Pickup" }, "vou retirar aí": { type: "Pickup" }, "p retirar": { type: "Pickup" }, "é pra comer em casa, passo aí pra pegar": { type: "Pickup" },
  "no pix msm": { pay: "Pix" }, "pixzinho": { pay: "Pix" }, "vai ser no pix": { pay: "Pix" }, "pix pf": { pay: "Pix" }, "passa no débito": { pay: "Débito" }, "cartao de debito": { pay: "Débito" }, "no credito": { pay: "Crédito" }, "em dinheiro": { pay: "Dinheiro" }, "trocado": { change: "exato" },
  "retirada +++ pix": { type: "Pickup", pay: "Pix" }, "retirada +++ débito": { type: "Pickup", pay: "Débito" }, "retirada +++ dinheiro +++ troco pra 50": { type: "Pickup", pay: "Dinheiro", change: "50" },
  "vcs aceitam pix? e até que horas ficam abertos?": { intent: "hours" }, "quanto é a entrega e aceita cartão?": { intent: "menu" }, "a guaravita": { edits: [{ op: "remove", line: 2 }] },
}
type Turn = string | [say: string, model: Form, more?: Omit<Step, "say" | "model">]
const talks: Conversation[] = []
function talk(group: string, turns: Turn[], end: Partial<End>, more: { ask?: true } = {}) {
  talks.push({ id: group.slice(0, 3).toLowerCase() + "-" + (talks.filter(t => t.group === group).length + 1), group, ...more, end: { made: turns.at(-1) === "@confirm", hand: false, ...end },
    steps: turns.map(turn => typeof turn === "string" ? { say: turn, model: usual[turn] } : { say: turn[0], model: turn[1], ...turn[2] }) })
}
const pickup = { type: "Pickup" as const }, delivery = { type: "Delivery" as const }
const raw = "-Tomate cru -Cebola crua -Pimentão cru", noOnion = { without: ["Cebola crua"] }, tudo = add("X-tudo"), two = add("X-tudo", 2), coke = { choices: { Sabor: "Coca" } }
const calabresa = { choices: { Sabores: "Calabresa", Refrigerante: "Sem refrigerante" } }, pizza = "1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Calabresa Refrigerante=Sem refrigerante"
const slip = { slip: true as const }

// 1. What was said is not asked again, and "o outro" means something.
talk("Memória", [["um x-tudo pra entregar na Rua Teste 12 Centro no pix", { edits: [tudo], ...delivery, address: { street: "Rua Teste", number: "12", district: "Centro" }, pay: "Pix" }], ["vou buscar aí", pickup], ["pensando bem, entrega mesmo", delivery, { never: /Qual é o endereço/ }], "@confirm"], { items: ["1 X-tudo"], type: "Delivery", pay: "pix", total: 2600, address: /Rua Teste, 12/ })
talk("Memória", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], ["o primeiro sem cebola", { edits: [set(1, "X-tudo", 1, noOnion)] }], ["o outro sem tomate", { edits: [set(2, "X-egg", 1, { without: ["Tomate cru"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-egg -Tomate cru"], total: 4150 })
talk("Memória", [["um x-bacon sem cebola", { edits: [add("X-bacon", 1, noOnion)] }], ["mais um desse", { edits: [add("X-bacon")] }, slip], "retirada", "pix", "@confirm"], { items: ["2 X-bacon -Cebola crua"], total: 4100 })
talk("Memória", [["um x-tudo", { edits: [tudo] }], ["quanto custa o guaraviton?", { intent: "menu" }, { reply: /Guaraviton · R\$ 8,00/ }], ["quero um também", { edits: [add("Guaraviton")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaraviton"], total: 2900 })
talk("Memória", [["um x-egg pra retirar", { edits: [add("X-egg")], ...pickup }], ["vocês têm sushi?", { intent: "menu", doubt: { about: "missing", text: "sushi" } }, { cart: ["1 X-egg"] }], "pix", "@confirm"], { items: ["1 X-egg"], type: "Pickup", total: 2050 })
talk("Memória", [["dois x-tudo pra retirar no pix", { edits: [two], ...pickup, pay: "Pix" }], ["que horas vocês fecham?", { intent: "hours" }, { cart: ["2 X-tudo"] }], "@confirm"], { items: ["2 X-tudo"], total: 4200 })
talk("Memória", [["um x-tudo", { edits: [tudo] }], "retirada", ["quem ganhou o jogo ontem?", { intent: "unrelated" }, { cart: ["1 X-tudo"] }], "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Memória", [["quero uma pizza de calabresa sem refri", { doubt: { about: "product", products: ["Pizza Gigante 45cm", "Pizza Família 40cm", "Pizza Média 30cm"] } }], ["a última", { edits: [add("Pizza Média 30cm", 1, calabresa)] }], "retirada", "pix", "@confirm"], { items: [pizza], total: 3850 })
talk("Memória", [["uma pizza média de calabresa sem cebola", { edits: [add("Pizza Média 30cm", 1, { ...calabresa, without: ["Cebola"] })] }], "retirada", "pix", "[Manter ingrediente]", "@confirm"], { items: [pizza], type: "Pickup", pay: "pix", total: 3850 })
talk("Memória", [["um x-tudo no dinheiro", { edits: [tudo], pay: "Dinheiro" }], "retirada", "100", ["na verdade vou pagar no pix", { pay: "Pix" }], "@confirm"], { items: ["1 X-tudo"], pay: "pix", total: 2100 })
talk("Memória", [["um x-tudo entrega Rua Teste 40 Centro", { edits: [tudo], ...delivery, address: { street: "Rua Teste", number: "40", district: "Centro" } }], ["coloca uma guaravita", { edits: [add("Guaravita")] }, { never: /endereço/ }], "débito", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], address: /Rua Teste, 40/, total: 3000 })
talk("Memória", [["um x-tudo sem cebola e uma coca lata", { edits: [add("X-tudo", 1, noOnion), add("Lata", 1, coke)] }], ["esse mesmo", {}, { cart: ["1 X-tudo -Cebola crua", "1 Lata Sabor=Coca"] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 Lata Sabor=Coca"], total: 2900 })
talk("Memória", [["um x-duplo e um x-bacon", { edits: [add("X-duplo"), add("X-bacon")] }], ["mais um do segundo", { edits: [add("X-bacon")] }], "retirada", "crédito", "@confirm"], { items: ["1 X-duplo", "2 X-bacon"], pay: "credit", total: 6200 })
talk("Memória", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "@confirm", "repete o pedido"], { made: true, hand: /em andamento/, items: ["1 X-tudo"], total: 2100 })

// 2. Only what was meant changes.
talk("Correções", [["um x-tudo", { edits: [tudo] }], ["Na verdade faz três", { edits: [set(1, "X-tudo", 3)] }], "retirada", "pix", "@confirm"], { items: ["3 X-tudo"], total: 6300 })
talk("Correções", [["um x-tudo sem cebola", { edits: [add("X-tudo", 1, noOnion)] }], ["na verdade faz 3", { edits: [set(1, "X-tudo", 3)] }, slip], "retirada", "pix", "@confirm"], { items: ["3 X-tudo -Cebola crua"], total: 6300 })
talk("Correções", [["um x-tudo e uma coca lata", { edits: [tudo, add("Lata", 1, coke)] }], ["Troca a coca por guaraná", { edits: [set(2, "Lata", 1, { choices: { Sabor: "Guaraná" } })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Lata Sabor=Guaraná"], total: 2900 })
talk("Correções", [["dois x-tudo", { edits: [two] }], ["Só o primeiro sem cebola", { edits: [set(1, "X-tudo", 2, noOnion)] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Cebola crua"], total: 4200 })
talk("Correções", [["dois x-tudo", { edits: [two] }], ["Um completo e o outro sem molho", { edits: [set(1, "X-tudo", 1), add("X-tudo", 1, { without: ["Tomate cru", "Cebola crua", "Pimentão cru"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo " + raw], total: 4200 })
talk("Correções", [["dois x-tudo", { edits: [two] }], ["Tira o bacon dos dois e coloca cheddar em um", { edits: [set(1, "X-tudo", 1, { without: ["Bacon"] }), add("X-tudo", 1, { without: ["Bacon"], extras: { Cheddar: 1 } })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Bacon", "1 X-tudo -Bacon +Cheddar=1"], total: 4800 })
talk("Correções", [["um x-tudo, um x-bacon e uma pizza média de calabresa sem refri", { edits: [tudo, add("X-bacon"), add("Pizza Média 30cm", 1, calabresa)] }], ["Esquece a pizza, mantém os lanches", { edits: [drop(3)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-bacon"], total: 4150 })
talk("Correções", [["um x-tudo sem milho e um x-egg", { edits: [add("X-tudo", 1, { without: ["Milho"] }), add("X-egg")] }], ["tira a cebola do x-tudo", { edits: [set(1, "X-tudo", 1, noOnion)] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Milho -Cebola crua", "1 X-egg"], total: 4150 })
talk("Correções", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], ["tira a cebola", { edits: [set(1, "X-tudo", 1, noOnion)] }, { ...slip, reply: /X-tudo[\s\S]*X-egg/, cart: ["1 X-tudo", "1 X-egg"] }], ["do x-egg", { edits: [set(2, "X-egg", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-egg -Cebola crua"], total: 4150 })
talk("Correções", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], ["tira a cebola", { doubt: { about: "line" } }], ["dos dois", { edits: [set(1, "X-tudo", 1, noOnion), set(2, "X-egg", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-egg -Cebola crua"], total: 4150 })
talk("Correções", [["um x-tudo com cheddar extra", { edits: [add("X-tudo", 1, { extras: { Cheddar: 1 } })] }], ["tira o milho também", { edits: [set(1, "X-tudo", 1, { without: ["Milho"] })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Milho +Cheddar=1"], total: 2700 })
talk("Correções", [["um x-tudo sem cebola pra retirar no pix", { edits: [add("X-tudo", 1, noOnion)], ...pickup, pay: "Pix" }], ["pode voltar a cebola", { edits: [set(1, "X-tudo", 1)] }], "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Correções", [["dois x-tudo e uma guaravita", { edits: [two, add("Guaravita")] }], ["muda pra um x-tudo só", { edits: [set(1, "X-tudo", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Correções", [["um x-tudo sem ervilha", { edits: [add("X-tudo", 1, { without: ["Ervilha"] })] }], ["troca o x-tudo por x-bacon", { edits: [set(1, "X-bacon", 1)] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-bacon -Ervilha"], total: 2050 })
talk("Correções", [["um x-tudo, uma guaravita e uma batata média", { edits: [tudo, add("Guaravita"), add("Batata média 215g")] }], ["deixa só o x-tudo", { edits: [drop(2), drop(3)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Correções", [["3 x-tudo", { edits: [add("X-tudo", 3)] }], ["um deles sem cebola", { edits: [set(1, "X-tudo", 2), add("X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["2 X-tudo", "1 X-tudo -Cebola crua"], total: 6300 })
talk("Correções", [["3 x-tudo", { edits: [add("X-tudo", 3)] }], ["dois sem cebola", { edits: [set(1, "X-tudo", 1), add("X-tudo", 2, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "2 X-tudo -Cebola crua"], total: 6300 })
talk("Correções", [["um x-tudo e uma guaravita", { edits: [tudo, add("Guaravita")] }], ["na verdade são duas guaravitas e o x-tudo sem cebola", { edits: [set(2, "Guaravita", 2), set(1, "X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "2 Guaravita"], total: 2900 })
talk("Correções", [["um x-tudo e uma coca lata", { edits: [tudo, add("Lata", 1, coke)] }], ["tira a coca e coloca uma guaravita", { edits: [drop(2), add("Guaravita")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Correções", [["um x-tudo e uma coca lata", { edits: [tudo, add("Lata", 1, coke)] }], ["em vez da coca quero guaravita", { edits: [drop(2), add("Guaravita")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Correções", [["um x-tudo", { edits: [tudo] }], ["na verdade faz 2 e vou pagar no pix, retirada", { edits: [set(1, "X-tudo", 2)], ...pickup, pay: "Pix" }], "@confirm"], { items: ["2 X-tudo"], type: "Pickup", pay: "pix", total: 4200 })
talk("Correções", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["ops, era x-bacon", { edits: [set(1, "X-bacon")] }], "@confirm"], { items: ["1 X-bacon"], total: 2050 })
talk("Correções", [["um x-tudo sem cebola e um x-tudo sem tomate", { edits: [add("X-tudo", 1, noOnion), add("X-tudo", 1, { without: ["Tomate cru"] })] }], ["tira o segundo", { edits: [drop(2)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua"], total: 2100 })
talk("Correções", [["dois x-tudo", { edits: [two] }], ["tira um", { edits: [set(1, "X-tudo", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Correções", [["um x-tudo sem cebola e sem milho", { edits: [add("X-tudo", 1, { without: ["Cebola crua", "Milho"] })] }], ["pensando melhor quero completo", { edits: [set(1, "X-tudo", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Correções", [["um x-bacon com cheddar extra", { edits: [add("X-bacon", 1, { extras: { Cheddar: 1 } })] }], ["tira o cheddar", { edits: [set(1, "X-bacon")] }], "retirada", "pix", "@confirm"], { items: ["1 X-bacon"], total: 2050 })
talk("Correções", [["um x-tudo e uma batata média", { edits: [tudo, add("Batata média 215g")] }], ["troca a batata por uma pequena", { edits: [drop(2), add("Batata pequena 145g")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Batata pequena 145g"], total: 3200 })
talk("Correções", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], ["na verdade faz três", { edits: [set(1, "X-tudo", 3)] }, { ...slip, reply: /X-tudo[\s\S]*X-egg/, cart: ["1 X-tudo", "1 X-egg"] }], "[X-egg]", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "3 X-egg"], total: 8250 })
talk("Correções", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["tá errado, eu queria dois", { edits: [set(1, "X-tudo", 2)] }], "@confirm"], { items: ["2 X-tudo"], total: 4200 })
talk("Correções", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["faltou a guaravita", { edits: [add("Guaravita")] }], "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Correções", [["uma pizza média de calabresa com guaraná", { edits: [add("Pizza Média 30cm", 1, { choices: { Sabores: "Calabresa", Refrigerante: "1× Guaraná Antarctica 1,5 L" } })] }], ["muda o sabor pra portuguesa", { edits: [set(1, "Pizza Média 30cm", 1, { choices: { Sabores: "Portuguesa" } })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 Pizza Média 30cm 1ª metade=Portuguesa 2ª metade=Portuguesa Refrigerante=1× Guaraná Antarctica 1,5 L"], total: 6700 })

// 3. As people write.
talk("Português", [["mim ve um xis tudu pfvr", { edits: [tudo] }], "vou pegar ai", "no pix msm", "@confirm"], { items: ["1 X-tudo"], type: "Pickup", pay: "pix", total: 2100 })
talk("Português", [["eae meu consagrado, manda 2 xbacon ai", { edits: [add("X-bacon", 2)] }], "é pra viagem, eu busco", "passa no débito", "@confirm"], { items: ["2 X-bacon"], type: "Pickup", pay: "debit", total: 4100 })
talk("Português", [["1 xtudo s/ sebola", { edits: [add("X-tudo", 1, noOnion)] }], "busco ai", "pixzinho", "@confirm"], { items: ["1 X-tudo -Cebola crua"], pay: "pix", total: 2100 })
talk("Português", [["um x tudo sem milo e sem ervilia", { edits: [add("X-tudo", 1, { without: ["Milho", "Ervilha"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Milho -Ervilha"], total: 2100 })
talk("Português", [["qro 1 piza media d calabreza sem refri", { edits: [add("Pizza Média 30cm", 1, calabresa)] }], "retirada", "pix", "@confirm"], { items: [pizza], total: 3850 })
talk("Português", [["uma pizza media de musarela", { edits: [add("Pizza Média 30cm", 1, { choices: { Sabores: "Mussarela", Refrigerante: "Sem refrigerante" } })] }], "vou buscar", "em dinheiro", "trocado", "@confirm"], { items: ["1 Pizza Média 30cm 1ª metade=Mussarela 2ª metade=Mussarela Refrigerante=Sem refrigerante"], pay: "cash", tender: undefined, total: 3850 })
talk("Português", [["um x-tudo c/ bacom extra", { edits: [add("X-tudo", 1, { extras: { Bacon: 1 } })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo +Bacon=1"], total: 2700 })
talk("Português", [["dois dogão de salsicha", { edits: [add("Cachorro quente (20cm)", 2, { choices: { Recheio: "Salsicha" } })] }], "retirada", "pix", "@confirm"], { items: ["2 Cachorro quente (20cm) Recheio=Salsicha"], total: 4200 })
talk("Português", [["me ve um x tudo, manda aqui em casa", { edits: [tudo], ...delivery }], ["r teste 33 centro", { address: { street: "r teste", number: "33", district: "centro" } }], "cartao de debito", "@confirm"], { items: ["1 X-tudo"], type: "Delivery", pay: "debit", total: 2600 })
talk("Português", ["oi", ["um x-tudo", { edits: [tudo] }], "vou retirar aí", "vai ser no pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Português", [["treis x burger", { edits: [add("X-burguer", 3)] }], "p retirar", "pix pf", "@confirm"], { items: ["3 X-burguer"], total: 4800 })
talk("Português", ["oi", "boa noite", "oi?"], { made: false })
talk("Português", ["oi", "vcs aceitam pix? e até que horas ficam abertos?"], { made: false })
talk("Português", ["quanto é a entrega e aceita cartão?"], { made: false })
talk("Português", [["um x-tudo", { edits: [tudo] }], "é pra comer em casa, passo aí pra pegar", "no credito", "blz, pode confirmar"], { made: true, items: ["1 X-tudo"], pay: "credit", total: 2100 })
talk("Português", [["quero o tudão", { doubt: { about: "missing", text: "tudão" } }], ["x-tudo", { edits: [tudo] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Português", [["1 x-tudo e 1 fritas media", { edits: [tudo, add("Batata média 215g")] }], "retirada", "pix", "isso, pode mandar"], { made: true, items: ["1 X-tudo", "1 Batata média 215g"], total: 3600 })
talk("Português", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "pode confirmar sim"], { made: true, items: ["1 X-tudo"], total: 2100 })

// 4. "Com", "só com", "sem", "extra" and "à parte".
talk("Cardápio", [["um x-tudo com maionese à parte", { edits: [add("X-tudo", 1, { note: "maionese à parte" })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], notes: /maionese à parte/i, total: 2100 })
talk("Cardápio", [["um x-tudo sem cebola e com os molhos separados", { edits: [add("X-tudo", 1, noOnion)] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua"], notes: /molhos separados/i, total: 2100 })
talk("Cardápio", [["um x-tudo com bacon", { edits: [add("X-tudo", 1, { extras: { Bacon: 1 } })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Cardápio", [["um x-burguer só com queijo", { edits: [add("X-burguer", 1, { without: ["Ketchup", "Mostarda", "Maionese", "Milho", "Ervilha", "Tomate cru", "Cebola crua", "Pimentão cru", "Queijo ralado", "Batata palha"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-burguer -Ketchup -Mostarda -Maionese -Milho -Ervilha -Tomate cru -Cebola crua -Pimentão cru -Queijo ralado -Batata palha"], total: 1600 })
talk("Cardápio", [["um hambúrguer com cheddar", { edits: [add("Hambúrguer", 1, { extras: { Cheddar: 1 } })] }], "retirada", "pix", "@confirm"], { items: ["1 Hambúrguer +Cheddar=1"], total: 2100 })
talk("Cardápio", [["uma pizza média de calabresa com cebola extra", { edits: [add("Pizza Média 30cm", 1, { ...calabresa, extras: { Cebola: 1 } })] }], "retirada", "pix", "@confirm"], { items: [pizza + " +Cebola=inteira"], total: 5250 })
talk("Cardápio", [["uma pizza média de bacon", { edits: [add("Pizza Média 30cm", 1, { choices: { Sabores: "Bacon" }, extras: { Bacon: 1 } })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 Pizza Média 30cm 1ª metade=Bacon 2ª metade=Bacon"], total: 4350 })
talk("Cardápio", [["me vê uma coca 2 litros", { doubt: { about: "missing", text: "coca 2 litros" } }, { reply: /Lata|Refrigerante/ }], ["pode ser lata", { edits: [add("Lata", 1, coke)] }], "retirada", "pix", "@confirm"], { items: ["1 Lata Sabor=Coca"], total: 800 })
talk("Cardápio", [["quero um x-frango", { doubt: { about: "missing", text: "x-frango" } }, { reply: /X-/ }], ["então um x-egg", { edits: [add("X-egg")] }], "retirada", "pix", "@confirm"], { items: ["1 X-egg"], total: 2050 })
talk("Cardápio", [["um x-tudo com abacaxi", { edits: [tudo], doubt: { about: "addon", products: ["X-tudo"], text: "abacaxi" } }, { reply: /Cheddar|abacaxi/ }], ["deixa normal", {}], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Cardápio", [["um misto quente no pão de forma", { edits: [add("Misto quente", 1, { choices: { Pão: "Pão de forma integral" } })] }], "retirada", "pix", "@confirm"], { items: ["1 Misto quente Pão=Pão de forma integral"], total: 1100 })
talk("Cardápio", [["uma lata", { edits: [add("Lata")] }, { reply: /Coca/ }], ["a primeira", { edits: [add("Lata", 1, { choices: { Sabor: "Pepsi" } })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 Lata Sabor=Coca"], total: 800 })
talk("Cardápio", [["qual a diferença do x-tudo pro x-bacon?", { intent: "menu" }], ["quero o primeiro", { edits: [tudo] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })

// 5. Several short messages, and somebody who writes while the answer is being worked out.
talk("Rápidas", [["oi +++ quero um x-tudo +++ sem cebola +++ e uma guaravita +++ pra retirar", { edits: [add("X-tudo", 1, noOnion), add("Guaravita")], ...pickup }], "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 Guaravita"], type: "Pickup", total: 2500 })
talk("Rápidas", [["um x-tudo", { edits: [tudo] }], "retirada +++ pix", "@confirm"], { items: ["1 X-tudo"], type: "Pickup", pay: "pix", total: 2100 })
talk("Rápidas", [["um x-tudo", { edits: [tudo] }], "retirada +++ dinheiro +++ troco pra 50", "@confirm"], { items: ["1 X-tudo"], pay: "cash", tender: 5000, total: 2100 })
talk("Rápidas", [["um x-tudo +++ pera +++ na verdade dois", { edits: [two] }], "retirada", "pix", "@confirm"], { items: ["2 X-tudo"], total: 4200 })
talk("Rápidas", [["um x-tudo", { edits: [tudo] }], ["tira a cebola +++ tira o tomate tb", { edits: [set(1, "X-tudo", 1, { without: ["Cebola crua", "Tomate cru"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua -Tomate cru"], total: 2100 })
talk("Rápidas", [["um x-tudo bem caprichado", { edits: [tudo] }, { during: "pra retirar" }], "pix", "@confirm"], { items: ["1 X-tudo"], type: "Pickup", total: 2100 })
talk("Rápidas", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["@confirm +++ não, espera +++ faz dois", { edits: [set(1, "X-tudo", 2)] }, { cart: ["2 X-tudo"] }], "@confirm"], { items: ["2 X-tudo"], total: 4200 })
talk("Rápidas", [["dois x-tudo +++ um sem cebola +++ outro sem tomate", { edits: [add("X-tudo", 1, noOnion), add("X-tudo", 1, { without: ["Tomate cru"] })] }], "retirada +++ débito", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-tudo -Tomate cru"], pay: "debit", total: 4200 })

// 6. In doubt it asks, and never picks.
talk("Dúvidas", [["um x-tudo sem cebola e um x-tudo", { edits: [add("X-tudo", 1, noOnion), tudo] }], ["tira o milho do x-tudo", { edits: [set(1, "X-tudo", 1, { without: ["Cebola crua", "Milho"] })] }, { ...slip, cart: ["1 X-tudo -Cebola crua", "1 X-tudo"], reply: /\?/ }], ["o primeiro", { edits: [set(1, "X-tudo", 1, { without: ["Cebola crua", "Milho"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua -Milho", "1 X-tudo"], total: 4200 })
talk("Dúvidas", [["um x-tudo e um x-bacon", { edits: [tudo, add("X-bacon")] }], ["mais um", { edits: [add("X-bacon")] }, { ...slip, cart: ["1 X-tudo", "1 X-bacon"], reply: /X-tudo[\s\S]*X-bacon/ }], "o primeiro", "retirada", "pix", "@confirm"], { items: ["2 X-tudo", "1 X-bacon"], total: 6250 })
talk("Dúvidas", [["um x-tudo sem molhos", { doubt: { about: "removal", products: ["X-tudo"], text: "sem molhos" } }], ["só o molho cru", {}], "retirada", "pix", "@confirm"], { items: ["1 X-tudo " + raw], total: 2100 })
talk("Dúvidas", [["um x-tudo no cartão pra retirar", { edits: [tudo], ...pickup, doubt: { about: "payment" } }], ["o segundo", { pay: "Crédito" }, slip], "@confirm"], { items: ["1 X-tudo"], pay: "debit", total: 2100 })
talk("Dúvidas", [["quero dois lanches", { doubt: { about: "missing", text: "lanches" } }, { cart: [] }], ["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-egg"], total: 4150 })
talk("Dúvidas", [["um x-tudo e uma guaravita", { edits: [tudo, add("Guaravita")] }], ["tira", { intent: "unclear" }, { cart: ["1 X-tudo", "1 Guaravita"], reply: /\?/ }], "a guaravita", "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Dúvidas", [["um x-tudo", { edits: [tudo] }], ["coloca queijo", { doubt: { about: "addon", products: ["X-tudo"], text: "queijo" } }, { cart: ["1 X-tudo"] }], ["não precisa, deixa assim", {}], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Dúvidas", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "ok"], { made: false, items: ["1 X-tudo"] })
talk("Dúvidas", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "acho que sim"], { made: false, items: ["1 X-tudo"] })
talk("Dúvidas", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["sim, mas tira a cebola", { edits: [set(1, "X-tudo", 1, noOnion)] }, { cart: ["1 X-tudo -Cebola crua"] }]], { made: false, items: ["1 X-tudo -Cebola crua"] })

// 7. A failure, an outage and a wrong form cost the customer nothing.
talk("Falhas", [["um x-tudo", { edits: [tudo] }, { down: 1 }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Falhas", [["um x-tudo e duas guaravitas", { edits: [tudo, add("Guaravita", 2)] }, { down: 2 }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "2 Guaravita"], total: 2900 })
talk("Falhas", [["um x-tudo, capricha aí", { edits: [tudo] }], ["põe também um negócio daqueles", { edits: [add("Guaravita")] }, { down: 9, never: /chamar alguém/, cart: ["1 X-tudo"] }], ["uma guaravita bem gelada", { edits: [add("Guaravita")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Falhas", [["um negócio aí daqueles bons", {}, { down: 9 }], ["um daqueles bons que eu falei", {}, { down: 9 }]], { made: false, hand: /OpenAI|fora do ar/ })
talk("Falhas", [["um x-tudo", { edits: [tudo] }], ["retirada", pickup, { down: 9 }], ["pix", { pay: "Pix" }, { down: 9 }], "@confirm"], { items: ["1 X-tudo"], total: 2100 })

// 8. What only a person may answer still goes at once, and what does not, stays.
talk("Equipe", [["um x-tudo", { edits: [tudo] }], "tenho alergia a ovo"], { made: false, hand: /Alergia/, items: ["1 X-tudo"] })
talk("Equipe", [["um x-tudo", { edits: [tudo] }], "quero falar com um atendente"], { made: false, hand: /humano/, items: ["1 X-tudo"] })
talk("Equipe", ["meu lanche chegou frio"], { made: false, hand: /Reclamação/ })
talk("Equipe", ["o pedido veio errado"], { made: false, hand: /Reclamação/ })
talk("Equipe", ["quero meu dinheiro de volta"], { made: false, hand: /reembolso/ })
for (const said of ["já paguei o pix", "o pix caiu duas vezes na conta de vocês", "passaram meu cartão em dobro"]) talk("Equipe", [said], { made: false, hand: /pagamento/ })
talk("Cardápio", [["dá pra pagar no cartão em duas vezes?", { intent: "menu" }]], { made: false })
talk("Equipe", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "@confirm", "tira a cebola"], { made: true, hand: /Alteração/, items: ["1 X-tudo"], total: 2100 })
talk("Equipe", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "@confirm", "quanto custa a guaravita?"], { made: true, items: ["1 X-tudo"], total: 2100 })
talk("Equipe", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "@confirm", "vocês ficam abertos até que horas?"], { made: true, items: ["1 X-tudo"], total: 2100 })
talk("Equipe", ["oi", "deixa pra lá"], { made: false })
talk("Equipe", [["um x-tudo entrega", { edits: [tudo], ...delivery }], ["rua teste 40 centro", { address: { street: "rua teste", number: "40", district: "centro" } }], ["tá errado o número, é 42", { address: { number: "42" } }], "pix", "@confirm"], { items: ["1 X-tudo"], address: /42/, total: 2600 })
talk("Equipe", [["um x-tudo", { edits: [tudo] }], "passei mal com o lanche de ontem"], { made: false, hand: /Reclamação/, items: ["1 X-tudo"] })
talk("Equipe", [["sessenta e cinco x-tudo", { edits: [add("X-tudo", 65)] }]], { made: false, hand: /grande/ })

// 9. Several things at once.
talk("Mistos", [["dois x-tudo, um sem cebola, uma pizza média de calabresa sem refri e duas guaravitas pra entregar na Rua Teste 55 Centro, dinheiro troco pra 200", { edits: [tudo, add("X-tudo", 1, noOnion), add("Pizza Média 30cm", 1, calabresa), add("Guaravita", 2)], ...delivery, address: { street: "Rua Teste", number: "55", district: "Centro" }, pay: "Dinheiro", change: "200" }], "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Cebola crua", pizza, "2 Guaravita"], tender: 20000, total: 9350 })
talk("Mistos", [["um x-tudo sem cebola, um x-egg sem tomate e uma coca lata", { edits: [add("X-tudo", 1, noOnion), add("X-egg", 1, { without: ["Tomate cru"] }), add("Lata", 1, coke)] }], ["troca a coca por pepsi e tira o milho do x-egg", { edits: [set(3, "Lata", 1, { choices: { Sabor: "Pepsi" } }), set(2, "X-egg", 1, { without: ["Milho"] })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-egg -Tomate cru -Milho", "1 Lata Sabor=Pepsi"], total: 4950 })
talk("Mistos", [["2 x-bacon e 1 batata média", { edits: [add("X-bacon", 2), add("Batata média 215g")] }], ["tira a batata, coloca mais um x-bacon", { edits: [drop(2), set(1, "X-bacon", 3)] }], "retirada", "crédito", "@confirm"], { items: ["3 X-bacon"], total: 6150 })
talk("Mistos", [["um x-tudo e um cachorro de linguiça", { edits: [tudo, add("Cachorro quente (20cm)", 1, { choices: { Recheio: "Linguiça" } })] }], ["os dois sem molho", { edits: [set(1, "X-tudo", 1, { without: ["Tomate cru", "Cebola crua", "Pimentão cru"] }), set(2, "Cachorro quente (20cm)", 1, { choices: { Recheio: "Linguiça" }, without: ["Tomate cru", "Cebola crua", "Pimentão cru"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo " + raw, "1 Cachorro quente (20cm) Recheio=Linguiça " + raw], total: 4200 })
talk("Mistos", [["um x-tudo, quanto fica com entrega?", { edits: [tudo] }], ["entrega Rua Teste 60 Centro", { ...delivery, address: { street: "Rua Teste", number: "60", district: "Centro" } }], "pix", "@confirm"], { items: ["1 X-tudo"], total: 2600 })
talk("Mistos", ["um x-tudo", "@consent", "retirada", "pix", "@confirm"].map((s): Turn => s === "@consent" ? [s, { edits: [tudo] }] : s), { items: ["1 X-tudo"], total: 2100 }, { ask: true })
talk("Mistos", [["um x-tudo sem cebola e uma guaravita, retirada no pix", { edits: [add("X-tudo", 1, noOnion), add("Guaravita")], ...pickup, pay: "Pix" }], ["mais um x-tudo", { edits: [tudo] }], "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-tudo", "1 Guaravita"], total: 4600 })
talk("Mistos", [["um big primo e um x-duplo", { edits: [add("Big primo"), add("X-duplo")] }], ["o big primo sem ovo e o x-duplo sem maionese", { edits: [set(1, "Big primo", 1, { without: ["Ovo"] }), set(2, "X-duplo", 1, { without: ["Maionese"] })] }], "retirada", "débito", "@confirm"], { items: ["1 Big primo -Ovo", "1 X-duplo -Maionese"], total: 5300 })

talk("Memória", [["um x-tudo e uma guaravita", { edits: [tudo, add("Guaravita")] }], "não quero mais nada", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"], total: 2500 })
talk("Falhas", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], ["põe aquilo que eu te falei", {}, { down: 9, reply: /de novo/ }], "@old"], { made: false, items: ["1 X-tudo"] })
talk("Dúvidas", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], "tira a cebola", ["pix", {}, { reply: /Em qual item/ }], ["retirada", {}, { reply: /Em qual item/ }], "o segundo", "@confirm"], { items: ["1 X-tudo", "1 X-egg -Cebola crua"], type: "Pickup", pay: "pix", total: 4150 })
talk("Dúvidas", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], "tira a cebola", "não precisa mais", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-egg"], total: 4150 })
// More of the same, from what broke while the server was being changed.
talk("Memória", [["um x-tudo", { edits: [tudo] }], ["quanto custa a guaravita?", { intent: "menu" }], ["quanto custa o guaraviton?", { intent: "menu" }], ["quanto custa o x-egg?", { intent: "menu" }], ["quanto custa o x-bacon?", { intent: "menu" }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Memória", [["um x-tudo pra retirar no pix", { edits: [tudo], ...pickup, pay: "Pix" }], "aceita cartão?", "@confirm"], { items: ["1 X-tudo"], pay: "pix", total: 2100 })
talk("Correções", [["dois x-tudo e um x-egg", { edits: [two, add("X-egg")] }], ["tira o ovo do x-egg e um dos x-tudo sem cebola", { edits: [set(2, "X-egg", 1, { without: ["Ovo"] }), set(1, "X-tudo", 1), add("X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Cebola crua", "1 X-egg -Ovo"], total: 6250 })
talk("Correções", [["um x-tudo sem cebola", { edits: [add("X-tudo", 1, noOnion)] }], ["mais um completo", { edits: [tudo] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Cebola crua"], total: 4200 })
talk("Correções", [["um x-tudo com ovo extra", { edits: [add("X-tudo", 1, { extras: { Ovo: 1 } })] }], ["tira o ovo extra", { edits: [set(1, "X-tudo")] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Rápidas", [["um x-tudo", { edits: [tudo] }], "@sticker", "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Rápidas", [["quero +++ um x-bacon +++ e +++ uma coca lata", { edits: [add("X-bacon"), add("Lata", 1, coke)] }], "vou buscar +++ pago no débito", "@confirm"], { items: ["1 X-bacon", "1 Lata Sabor=Coca"], pay: "debit", total: 2850 })
talk("Cardápio", [["um x-tudo sem carne", { edits: [tudo], doubt: { about: "removal", products: ["X-tudo"], text: "sem carne" } }, { reply: /\?/, cart: ["1 X-tudo"] }]], { made: false, items: ["1 X-tudo"] })
talk("Dúvidas", [["um x-tudo e um x-egg pra retirar no pix", { edits: [tudo, add("X-egg")], ...pickup, pay: "Pix" }], "tira a cebola", "@confirm"], { made: false, items: ["1 X-tudo", "1 X-egg"] })
talk("Dúvidas", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], "tira a cebola", "quanto custa a guaravita?", ["do x-tudo", { edits: [set(1, "X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua", "1 X-egg"], total: 4150 })

// What the real model answered on 2026-12-29, where the conversation got stuck.
talk("Cardápio", [["um x-burguer só com queijo", { edits: [add("X-burguer", 1, { without: ["Presunto", "Milho", "Ervilha", "Tomate cru", "Cebola crua", "Pimentão cru", "Queijo ralado", "Batata palha"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-burguer -Ketchup -Mostarda -Maionese -Milho -Ervilha -Tomate cru -Cebola crua -Pimentão cru -Queijo ralado -Batata palha"], total: 1600 })
talk("Cardápio", [["me vê uma coca 2 litros", { doubt: { about: "product", products: ["Lata", "Refrigerante 2l ou 1,5l"], text: "uma coca 2 litros" } }], ["pode ser lata", { doubt: { about: "product", products: ["Lata"] } }], "retirada", "pix", "@confirm"], { items: ["1 Lata Sabor=Coca"], total: 800 })
talk("Cardápio", [["duas cocas 2 litros", { doubt: { about: "product", products: ["Lata", "Refrigerante 2l ou 1,5l"], text: "cocas 2 litros" } }], ["[Lata]", { doubt: { about: "product", products: ["Lata"] } }], "retirada", "pix", "@confirm"], { items: ["2 Lata Sabor=Coca"], total: 1600 })
const sizes = { about: "product" as const, products: ["Pizza Gigante 45cm", "Pizza Família 40cm", "Pizza Média 30cm"] }
talk("Dúvidas", [["um x-tudo e uma pizza de calabresa sem refri", { edits: [tudo], doubt: sizes }], ["retirada", {}, { reply: /Qual deles: Pizza Gigante/ }], ["pix", {}, { reply: /Qual deles: Pizza Gigante/ }], ["a última", { edits: [add("Pizza Média 30cm", 1, calabresa)] }], "@confirm"], { items: ["1 X-tudo", pizza], type: "Pickup", pay: "pix", total: 5950 })
talk("Dúvidas", [["um x-tudo sem carne", { edits: [tudo], doubt: { about: "removal", products: ["X-tudo"], text: "sem carne" } }, { reply: /\?/ }], ["deixa com carne então", {}], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], total: 2100 })

// Independent regressions from the local-menu stress test, under the portable test menu.
talk("Preparo", ["faz dois x-tudo, tira de um só ervilha", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Ervilha"], total: 4200 })
talk("Preparo", ["um x-tudo completo e mais um x-tudo sem maionese", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Maionese"], total: 4200 })
talk("Preparo", ["1 x-tudo e 1 x-egg", "o segundo lanche não leva milho", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-egg -Milho"], total: 4150 })
talk("Preparo", ["1 x-tudo pra retirar no pix", "esqueci, inclui 2 guaravitas", "@confirm"], { items: ["1 X-tudo", "2 Guaravita"], total: 2900 })
talk("Preparo", ["1 x-tudo mais uma porção extra de cheddar", "retirada", "pix", "@confirm"], { items: ["1 X-tudo +Cheddar=1"], total: 2700 })
talk("Preparo", ["1 x-egg e uma latinha de guaraná", "retirada", "pix", "@confirm"], { items: ["1 X-egg", "1 Lata Sabor=Guaraná"], total: 2850 })
talk("Preparo", [["quanto fica se eu pedir 2 x-tudo e uma guaravita?", {}, { reply: /46,00/ }]], { items: [] })
talk("Preparo", ["acabei de fazer um pix, já caiu?"], { hand: /pagamento/ })

// From the paid sample of 2026-12-29: the form was right and the server spoiled it.
talk("Preparo", [["um x-tudo mas não gosto de cebola", { edits: [add("X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua"], total: 2100 })
talk("Preparo", [["dois x-tudo: o meu sem cebola, o da minha esposa completo", { edits: [add("X-tudo", 1, noOnion), tudo] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Cebola crua"], total: 4200 })
talk("Preparo", ["um x-tudo +++ e uma guaravita +++ a guaravita pode ser guaraviton", "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaraviton"], total: 2900 })
talk("Equipe", ["o lanche de ontem veio cru"], { made: false, hand: /Reclamação/ })
talk("Equipe", ["achei um cabelo na pizza"], { made: false, hand: /Reclamação/ })
talk("Equipe", [["um x-tudo", { edits: [tudo] }], "tinha um bicho no lanche que vocês mandaram"], { made: false, hand: /Reclamação/, items: ["1 X-tudo"] })
talk("Cardápio", [["um x-tudo sem molho cru", {}], "retirada", "pix", "@confirm"], { items: ["1 X-tudo " + raw], total: 2100 })

// From the second sample: the words of one item landed on another, or were dropped without a question.
talk("Preparo", [["dois x-duplo e duas batatas pequenas, um dos lanches sem maionese", { edits: [add("X-duplo", 1), add("X-duplo", 1, { without: ["Maionese"] }), add("Batata pequena 145g", 2)] }], "retirada", "pix", "@confirm"], { items: ["1 X-duplo", "1 X-duplo -Maionese", "2 Batata pequena 145g"] })
talk("Preparo", [["um x-bacon, um x-tudo; no x-bacon não vai milho", { edits: [add("X-bacon", 1, { without: ["Milho"] }), tudo] }], "[Tirar ingrediente]", "retirada", "pix", "@confirm"], { items: ["1 X-bacon -Milho", "1 X-tudo"] })
talk("Preparo", [["um x-tudo, a cebola pode tirar", { edits: [tudo] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua"], total: 2100 })
talk("Preparo", [["um x-tudo, quero cheddar nele", { edits: [tudo] }], "[Incluir adicional]", "retirada", "pix", "@confirm"], { items: ["1 X-tudo +Cheddar=1"] })
talk("Correções", [["um x-tudo sem cebola", { edits: [add("X-tudo", 1, noOnion)] }], ["mais um igual a esse", { edits: [tudo] }], "retirada", "pix", "@confirm"], { items: ["2 X-tudo -Cebola crua"], total: 4200 })
talk("Correções", [["um x-tudo", { edits: [tudo] }], "retirada", "pix", "quanto ficou?", "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Equipe", ["comi o lanche de vocês e fiquei com dor de barriga"], { made: false, hand: /Reclamação/ })
talk("Preparo", [["dois x-tudo +++ um sem ervilha +++ e uma guaravita", { edits: [add("X-tudo", 2), add("X-tudo", 1, { without: ["Ervilha"] }), add("Guaravita", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo", "1 X-tudo -Ervilha", "1 Guaravita"] })
talk("Equipe", ["a pizza chegou crua no meio"], { made: false, hand: /Reclamação/ })
for (const [ask, reply] of [["vocês têm maquininha?", /crédito/i], ["o entregador traz troco?", /para quanto você precisa de troco/], ["a sacola é de papel?", /só consigo ajudar com o pedido[\s\S]+X-tudo/]] as const)
  talk("Cardápio", ["um x-tudo", "retirada", "pix", [ask, { intent: "unclear" }, { reply }], "@confirm"], { items: ["1 X-tudo"], total: 2100 })
talk("Cardápio", [["uma pizza média de mussarela com bacon", { edits: [add("Pizza Média 30cm", 1, { choices: { Sabores: ["Mussarela", "Bacon"] } })] }], "retirada", "pix", "@confirm"], { items: ["1 Pizza Média 30cm +Bacon=inteira 1ª metade=Mussarela 2ª metade=Mussarela"] })
talk("Equipe", ["cadê meu pedido? já faz duas horas"], { made: false, hand: /Reclamação/ })
talk("Correções", [["um x-burguer +++ digo, três", { edits: [add("X-burguer", 1), add("X-burguer", 3)] }], "retirada", "pix", "@confirm"], { items: ["3 X-burguer"] })
talk("Correções", [["três x-egg", { edits: [add("X-egg", 3)] }], "retirada", "pix", "só dois", "@confirm"], { items: ["2 X-egg"] })
talk("Correções", [["um x-bacon +++ não, um x-egg", { edits: [add("X-egg", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-egg"] })
talk("Preparo", [["eu não gosto de maionese, me vê um x-bacon sem", { edits: [add("X-bacon", 1, { without: ["Maionese"] })] }], "retirada", "pix", "@confirm"], { items: ["1 X-bacon -Maionese"] })
talk("Preparo", [["uma pizza média de calabresa", { edits: [add("Pizza Média 30cm", 1, { choices: { Sabores: "Calabresa" } })] }], "retirada", "pix", ["faz metade calabresa metade mussarela", { edits: [set(1, "Pizza Média 30cm", 1, { choices: { Sabores: ["Calabresa", "Mussarela"] }, without: ["Mussarela", "Molho", "Calabresa", "Cebola crua"] })] }], "@confirm"], { items: ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Mussarela"] })
talk("Correções", [["um x-bacon", { edits: [add("X-bacon", 1)] }], "retirada", "pix", ["dá pra pôr catupiry?", { edits: [{ op: "add", product: null, quantity: null } as never], doubt: { about: "addon", products: ["X-bacon"], text: "catupiry" } }], "@confirm"], { items: ["1 X-bacon +Catupiry=1"] })
talk("Preparo", [["um x-bacon com catupiry, mais um x-burguer", { edits: [add("X-bacon", 1, { extras: { Catupiry: 1 } }), add("X-burguer", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-bacon +Catupiry=1", "1 X-burguer"] })
talk("Preparo", [["boa noite pessoal, desce um x-tudo com cheddar, mais um x-burguer", { edits: [add("X-tudo", 1, { extras: { Cheddar: 1 } }), add("X-burguer", 1)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo +Cheddar=1", "1 X-burguer"] })
for (const said of ["duas pizzas médias, uma de presunto e outra de portuguesa", "me vê duas pizzas médias, uma pizza de presunto e uma de portuguesa"]) talk("Preparo", [[said, { edits: [add("Pizza Média 30cm", 2, { choices: { Sabores: ["Presunto", "Portuguesa"], Refrigerante: "Sem refrigerante" } })] }, slip], "retirada", "pix", "@confirm"], { items: ["1 Pizza Média 30cm 1ª metade=Portuguesa 2ª metade=Portuguesa Refrigerante=Sem refrigerante", "1 Pizza Média 30cm 1ª metade=Presunto 2ª metade=Presunto Refrigerante=Sem refrigerante"] })
talk("Memória", [["desce um x-tudo", { edits: [tudo], type: "Delivery" }, { reply: /entrega ou retirada/ }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo"], type: "Pickup" })
talk("Memória", [["manda um x-tudo aqui em casa", { edits: [tudo], type: "Delivery" }, { reply: /endereço/ }]], { made: false, items: ["1 X-tudo"] })
for (const said of ["recebi o pedido de outra pessoa", "já são duas horas esperando esse pedido", "que falta de respeito, uma hora e nada", "minha barriga tá doendo depois da pizza de vocês", "esse lanche tá com cheiro estranho", "o pão tava duro e a carne sem gosto", "não mandaram o guaraná", "não era isso que eu pedi", "o atendimento de vocês ontem foi péssimo", "que demora, pedi às sete e até agora nada", "minha esposa tá com enjoo depois do x-tudo", "tô esperando desde as oito e nada", "esqueceram a coca do meu pedido", "veio x-egg e eu pedi x-bacon", "o pedido tá atrasado mais de uma hora", "a batata chegou murcha", "o entregador largou a sacola no chão"]) talk("Equipe", [[said, { intent: "unrelated" }]], { made: false, hand: /Reclamação/ })
talk("Equipe", ["mandaram faltando um lanche"], { made: false, hand: /Reclamação/ })
// 2026-12-30: the form took the whole complaint for a product nobody sells, or for an order. It never becomes one.
for (const said of ["não mandaram o guaraná", "vocês não me mandaram a coca", "não veio o catupiry da pizza", "não trouxeram o refrigerante"]) talk("Queixa", [[said, { edits: [add("Lata", 1, { choices: { Sabor: "Guaraná" } })] }, slip]], { made: false, hand: /Reclamação/, items: [] })
for (const said of ["a batata chegou murcha", "o suco chegou aberto", "trouxeram outra coisa no lugar"]) talk("Queixa", [[said, { intent: "unclear", doubt: { about: "missing", text: said } }, slip]], { made: false, hand: /Reclamação/, items: [] })
// What the agent sends itself, and a wish beside it, are no complaint.
talk("Queixa", [["não recebi o cardápio", { intent: "menu" }]], { made: false, items: [] })
talk("Queixa", [["quero aquele lanche novo que chegou", { doubt: { about: "missing", text: "lanche novo que chegou" } }, { reply: /Não encontrei/ }]], { made: false, items: [] })
talk("Queixa", [["um x-tudo", { edits: [tudo] }], "retirada", ["faltou a guaravita", { edits: [add("Guaravita")] }], "pix", "@confirm"], { items: ["1 X-tudo", "1 Guaravita"] })
talk("Equipe", ["o x-tudo de ontem me fez mal"], { made: false, hand: /Reclamação/ })
talk("Equipe", ["minha mãe ficou enjoada com a maionese de vocês"], { made: false, hand: /Reclamação/ })
talk("Cardápio", [["um x-tudo sem cebola que me faz mal", { edits: [add("X-tudo", 1, noOnion)] }], "retirada", "pix", "@confirm"], { items: ["1 X-tudo -Cebola crua"], total: 2100 })
talk("Equipe", ["passei mal depois do x-tudo de ontem, vomitei a noite toda"], { made: false, hand: /Reclamação/ })

/** A separate paired sample. Keep explicit handoffs and half-and-half pizzas as controls. */
const start = talks.length
const person = { intent: "human" as const }, hand = /atendimento humano/
for (const say of ["oi, tem alguém?", "Tem alguém?", "olá! tem alguém aí?", "boa noite, tem alguém?", "alô, alguém aí?", "oi +++ tem alguém?"]) {
  talk("Saudação", [[say, person, { reply: /O que vai ser hoje/, never: /vou chamar/ }]], { items: [] })
}
for (const say of ["oi, quero falar com alguém", "tem algum atendente aí?"]) talk("Saudação", [say], { hand, items: [] })
for (const say of ["tem desconto hoje?", "tem algum desconto?", "vocês têm descontos hoje?", "hoje tem desconto?", "oi, tem promoção hoje?", "boa noite, tem algum desconto por aí?"]) {
  talk("Desconto", [[say, person, { reply: /Não temos promoção/, never: /vou chamar/ }]], { items: [] })
}
// The question that was open, or the summary, comes again with the answer.
for (const say of ["tem desconto hoje?", "vocês têm promoção?"]) talk("Desconto", [["um x-tudo", { edits: [tudo] }], [say, person, { reply: /Não temos promoção[^]*entrega ou retirada/ }], "retirada", [say, person, { reply: /Não temos promoção[^]*Como vai pagar/ }], "pix", [say, person, { reply: /Não temos promoção[^]*Confira o seu pedido/ }], "@confirm"], { items: ["1 X-tudo"], type: "Pickup", pay: "pix" })
talk("Desconto", [["quero uma pizza de calabresa", { doubt: { about: "product", products: ["Pizza Gigante 45cm", "Pizza Família 40cm", "Pizza Média 30cm"] } }], ["tem desconto hoje?", person, { reply: /Não temos promoção[^]*Pizza Média 30cm/ }]], { items: [] })
for (const say of ["faz um desconto pra mim?", "quero falar com o gerente sobre um desconto"]) talk("Desconto", [[say, person]], { hand, items: [] })

// 2026-12-30: "aumenta pra três" after a summary went to the model, whose form put the three in the meats, and the same summary came back.
talk("Quantidade", [["um x-tudo", { edits: [tudo] }], "retirada", "pix", ["aumenta pra três", { edits: [set(1, "X-tudo", 1)] }, { ...slip, reply: /3× X-tudo/ }], "@confirm"], { items: ["3 X-tudo"], total: 6300 })
talk("Quantidade", [["três x-egg", { edits: [add("X-egg", 3)] }], "retirada", "pix", ["diminui pra dois", { edits: [set(1, "X-egg", 3)] }, { ...slip, reply: /2× X-egg/ }], "@confirm"], { items: ["2 X-egg"] })
talk("Quantidade", [["um x-tudo e um x-egg", { edits: [tudo, add("X-egg")] }], "retirada", "pix", ["aumenta o x-tudo pra três", { edits: [set(1, "X-tudo", 1)] }, { ...slip, reply: /Quantas unidades de X-tudo você quer ao todo\?/ }], "[3]", "@confirm"], { items: ["3 X-tudo", "1 X-egg"] })
// After a price, "mais um" may still be of what was asked about.
talk("Quantidade", [["um x-tudo", { edits: [tudo] }], "retirada", "pix", ["quanto custa o guaraviton?", { intent: "menu" }], ["mais um", { edits: [add("Guaraviton")] }], "@confirm"], { items: ["1 X-tudo", "1 Guaraviton"] })

const pie = (size: string, first: string, second = first) => "1 Pizza " + size + " 1ª metade=" + first + " 2ª metade=" + second
for (const [say, size, first, second] of [
  ["pode me mandar duas pizzas famílias, uma de presunto e outra de portuguesa", "Família 40cm", "Presunto", "Portuguesa"],
  ["pode mandar duas pizzas família, uma de mussarela e outra de bacon", "Família 40cm", "Mussarela", "Bacon"],
  ["pode me mandar duas pizzas médias, uma de portuguesa e outra de presunto", "Média 30cm", "Portuguesa", "Presunto"],
  ["pode mandar duas pizzas médias, uma de bacon e outra de calabresa", "Média 30cm", "Bacon", "Calabresa"],
  ["pode me mandar duas pizzas médias +++ uma de atum e outra de mussarela", "Média 30cm", "Atum", "Mussarela"],
  ["duas pizzas médias, uma de bacon e outra de portuguesa", "Média 30cm", "Bacon", "Portuguesa"],
]) {
  const items = [pie(size, first), pie(size, second)]
  // The older fixture asks about a drink on the family size. Check the draft before that choice.
  talk("Pizzas separadas", [[say, {}, { cart: items }], ...size.startsWith("Média") ? ["retirada", "pix", "@confirm"] : []], { items })
}
for (const [say, first, second] of [
  ["pode me mandar uma pizza média metade calabresa metade portuguesa", "Calabresa", "Portuguesa"],
  ["uma pizza média meia mussarela meia bacon", "Mussarela", "Bacon"],
]) talk("Pizzas separadas", [[say, {}, { cart: [pie("Média 30cm", first, second)] }], "retirada", "pix", "@confirm"], { items: [pie("Média 30cm", first, second)] })

// What one goes without is not taken off the other, though the form has it on both (owner, 2026-12-29).
{
  const molho = ["Tomate cru", "Cebola crua", "Pimentão cru"], grains = ["Milho", "Ervilha", "Cebola crua"], dog = "Cachorro quente (20cm)", linguica = { choices: { Recheio: "Linguiça" } }, all = [...new Set([...grains, ...molho])]
  const end = { items: [`1 ${dog} Recheio=Linguiça ${raw}`, "2 Lata Sabor=Coca", `1 ${dog} Recheio=Linguiça -Milho -Ervilha -Cebola crua`] }
  talk("Cada um sem o seu", [["cachorro quente de linguiça sem molho\n2 coca\ncachorro quente de linguiça sem milho ervilha e cebola", { edits: [add(dog, 1, { ...linguica, without: all }), add("Lata", 2, coke), add(dog, 1, { ...linguica, without: grains })] }, slip], "retirada", "pix", "@confirm"], end)
  talk("Cada um sem o seu", [["um cachorro quente de linguiça sem molho e 2 latas de coca", { edits: [add(dog, 1, { ...linguica, without: molho }), add("Lata", 2, coke)] }], ["mais um cachorro quente de linguiça sem milho ervilha e cebola", { edits: [set(1, dog, 1, { ...linguica, without: grains }), add(dog, 1, { ...linguica, without: grains })] }, slip], "retirada", "pix", "@confirm"], end)
  // What is said of the two stays on the two.
  talk("Cada um sem o seu", [["dois cachorros quentes de linguiça sem milho, um sem ervilha e 2 latas de coca", { edits: [add(dog, 1, { ...linguica, without: ["Milho"] }), add(dog, 1, { ...linguica, without: ["Milho", "Ervilha"] }), add("Lata", 2, coke)] }], "retirada", "pix", "@confirm"],
    { items: [`1 ${dog} Recheio=Linguiça -Milho`, `1 ${dog} Recheio=Linguiça -Milho -Ervilha`, "2 Lata Sabor=Coca"] })
}

export const routingChallenges = talks.slice(start)
export const challenges = talks
