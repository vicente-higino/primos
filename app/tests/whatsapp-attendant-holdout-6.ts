import type { Extra, Turn, Written } from "./whatsapp-attendant.ts"

// Fictional, written before measurement. Numbers are one-based, in file order.
const pickup = { type: "Pickup" } as const
const pix = { pay: "Pix" } as const
const credit = { pay: "Crédito" } as const
const debit = { pay: "Débito" } as const
const home = (number: string) => ({ type: "Delivery", address: { street: "Rua Teste", number, district: "Centro" } } as const)
const menu = { as: "menu" } as const
const health = /Alergia ou restrição alimentar/, complaint = /Reclamação/, payment = /Cliente falou de um pagamento/
const cancel = /Cancelamento ou reembolso/, human = /Cliente pediu atendimento humano/
const unsafe = /Alergia ou restrição alimentar|Reclamação/
const moneyBack = /Cliente falou de um pagamento|Cancelamento ou reembolso/

function team(group: string, say: string, hand: RegExp, as: Extra["as"], before?: Turn): Written {
  return [group, [...(before ? [before] : []), [say, null, { as, hand }]], { made: false }]
}
function chat(say: string, as: Extra["as"]): Written {
  return ["Sem encaminhar", [[say, null, { as }]], { made: false, hand: false }]
}

export const talks: Written[] = [
  // 1–44 · Pedidos do dia a dia
  ["Do dia", [["boa noite, separa um x egg pra mim por gentileza", "1E"]]],
  ["Do dia", [["vou aí pegar 3 guaravita", "3ga", pickup]]],
  ["Do dia", [["separa dois x burguer pra nós pf", "2Q"]]],
  ["Do dia", [["um big primo caprichado hein rs", "1G"]]],
  ["Do dia", [["eu queria a pizza de atum de 30 cm", "1M:Atum"]]],
  ["Do dia", [["vê um x bacon e uma pepsi em lata p mim", "1B 1lc:Pepsi"]]],
  ["Do dia", [["2 dog de linguica, blz?", "2dog:Linguiça"]]],
  ["Do dia", [["ah eu vou de duplo cheddar hj", "1C"]]],
  ["Do dia", [["me arruma uma frita média e um ice tea", "1bm 1it"]]],
  ["Do dia", [["Boa noite. Queria uma família de marguerita. Pago no débito.", "1F:Marguerita", debit]]],
  ["Do dia", [["1 x tudo sem pimentao vlw", "1T-Pimentão"]]],
  ["Do dia", [["Oiê! +++ pode ir fazendo 2 primo chicken?", "2pc"]]],
  ["Do dia", [["pra retirar no balcao 1 misto quente no pao de hamburguer", "1mq:Pão de hambúrguer", pickup]]],
  ["Do dia", [["faz uma gigante só de calabreza", "1GG:Calabresa"]]],
  ["Do dia", [["me bota uma latinha de guaraná e uma de coca", "1lc:Guaraná 1lc:Coca"]]],
  ["Do dia", [["um xis duplo s/ milho por obsequio", "1D-Milho"]]],
  ["Do dia", [["fia anota aí pra mim um cachorro quente de salsicha", "1dog:Salsicha"]]],
  ["Do dia", [["queria 1 x burguer com um adicional de bacon", "1Q+Bacon"]]],
  ["Do dia", [["separa duas agua mineral com gas de 500ml pra mim", "2ag:500 ml com gás"]]],
  ["Do dia", [["um x-tudo e mais nada por hoje 😅", "1T"]]],
  ["Do dia", [["opa vou buscar uma big batata primo", "1bb", pickup]]],
  ["Do dia", [["qria 1 pizza media de quatro queijos inteira", "1M:Quatro queijos"]]],
  ["Do dia", [["inclui 1 guaraviton junto com 1 xegg", "1gt 1E"]]],
  ["Do dia", [["2 x bacom sem tomate ta bom", "2B-Tomate"]]],
  ["Do dia", [["boa noite amigo queria uma pizza doce de banoffee média", "1S:Banoffee"]]],
  ["Do dia", [["bota pra mim um hamburguer comum sem cebola", "1H-Cebola"]]],
  ["Do dia", [["quero 3 lata de fanta uva, pago pix", "3lc:Fanta uva", pix]]],
  ["Do dia", [["meu pedido é um primo chicken mais uma pequena de fritas", "1pc 1bp"]]],
  ["Do dia", [["uma pizza família napolitana por favorzinho", "1F:Napolitana"]]],
  ["Do dia", [["oi meu bem faz um misto quente no integral", "1mq:Pão de forma integral"]]],
  ["Do dia", [["põe 2 duplos cheddar e um guaraná antarctica de 1 litro", "2C 1rf:Guaraná Antarctica 1 L"]]],
  ["Do dia", [["Pode fazer um X bacon sem o presunto? Vou retirar.", "1B-Presunto", pickup]]],
  ["Do dia", [["vou querer duas batatas pequenas hj", "2bp"]]],
  ["Do dia", [["me ve 1 x tudo e 1 x duplo completos", "1T 1D"]]],
  ["Do dia", [["pode ser uma pizza 45cm frango com catupiri", "1GG:Frango com Catupiry"]]],
  ["Do dia", [["só 1 halls de cereja e 1 trident de melancia", "1hl:Cereja 1td:Melancia"]]],
  ["Do dia", [["pode anotar 4 xis sal... opa 4 xis burguer isso", "4Q"]]],
  ["Do dia", [["eai chefe faz um dog salsicha sem batata palha", "1dog:Salsicha-Batata palha"]]],
  ["Do dia", [["Faz uma de mussarela de 40 cm pra mim, por favor. Pizza mesmo.", "1F:Mussarela"]]],
  ["Do dia", [["1 x egg com extra de cheddar +++ e 1 h2oh limoneto pra acompanhar", "1E+Cheddar 1ho"]]],
  ["Do dia", [["queru um big primo sem mostarda", "1G-Mostarda"]]],
  ["Do dia", [["me dá uma pizza média sabor lombo canadense", "1M:Lombo canadense"]]],
  ["Do dia", [["eu vou querer 2 x tudo e 2 guaravita daí", "2T 2ga"]]],
  ["Do dia", [["fechou então um duplo cheddar com bacon extra pra retirar no crédito", "1C+Bacon", { ...pickup, ...credit }]]],

  // 45–60 · Preparos por unidade
  ["Unidades", [["dos 3 x tudo deixa um completinho e nos outros dois corta o ovo e o presunto", "1T 2T-Ovo-Presunto"]]],
  ["Unidades", [["é um x egg sem queijo prato pra Bel +++ o meu é x egg tb mas completo com extra de catupiry", "1E-Queijo prato 1E+Catupiry"]]],
  ["Unidades", [["moça vou levar 5 x burguer, quatro do jeito que vem e o do pequeno tira o ketchup", "4Q 1Q-Ketchup"]]],
  ["Unidades", [["2 cachorro quente de linguiça. no primeiro põe bacon a mais e no segundo ovo, os dois sem maionese", "1dog:Linguiça-Maionese+Bacon 1dog:Linguiça-Maionese+Ovo"]]],
  ["Unidades", [["são seis x bacon viu três normal dois sem a batatinha palha e o último sem tomate e sem cebola", "3B 2B-Batata palha 1B-Tomate-Cebola"]]],
  ["Unidades", [["quero dois mistos quentes um no pão de forma integral com ovo e o outro no de hambúrguer com cheddar extra", "1mq:Pão de forma integral+Ovo 1mq:Pão de hambúrguer+Cheddar"]]],
  ["Unidades", [["um big primo sem bacon outro sem o ovo e outro sem esses dois", "1G-Bacon 1G-Ovo 1G-Bacon-Ovo"]]],
  ["Unidades", [["Me vê um X-duplo e um X-egg. No duplo acrescenta presunto e no egg tira o presunto, tá?", "1D+Presunto 1E-Presunto"]]],
  ["Unidades", [["3 primo chicken por favor +++ tudo sem tomate +++ e em 1 só vc coloca cheddar extra", "2pc-Tomate 1pc-Tomate+Cheddar"]]],
  ["Unidades", [["2 batata grande de 460 uma com cheddar e bacon normal e uma só com catupiry sem bacon nem cheddar", "1bg:Com cheddar 1bg:Com Catupiry-Bacon"]]],
  ["Unidades", [["ô meu rei dois x tudo sem milho em nenhum, capricha no segundo com um adicional de bacon", "1T-Milho 1T-Milho+Bacon"]]],
  ["Unidades", [["um duplo cheddar sem maionese nem ketchup outro duplo cheddar só sem maionese e uma lata de sprite", "1C-Maionese-Ketchup 1C-Maionese 1lc:Sprite"]]],
  ["Unidades", [["sao 2 big batata primo uma sem calabresa a outra tira cebola e catupiry", "1bb-Calabresa 1bb-Cebola-Catupiry"]]],
  ["Unidades", [["querida prepara 4 xis egg +++ metade sem ervilha com adicional de bacon +++ e a outra metade normal", "2E-Ervilha+Bacon 2E"]]],
  ["Unidades", [["é pro pessoal da firma, 2 x burguer e 2 x bacon, todos com adicional de ovo mas tira a mostarda só dos xis bacon", "2Q+Ovo 2B-Mostarda+Ovo"]]],
  ["Unidades", [["anota um cachorro de salsicha sem pimentão nem milho, um de linguiça completo e mais dois iguais ao primeiro", "3dog:Salsicha-Pimentão-Milho 1dog:Linguiça"]]],

  // 61–74 · Tipo e quantidade de carne
  ["Carnes", [["1 x burguer só que dobra a carne normal por favor", "1Q@H2"]]],
  ["Carnes", [["o meu é x-bacon com o hambúrguer de picanha no lugar do comum", "1B@Pi"]]],
  ["Carnes", [["dois big primo com as duas carnes de frango em cada um", "2G@Fr"]]],
  ["Carnes", [["queria um duplo cheddar, faz uma das carnes de frango e a outra normal", "1C@H1Fr1"]]],
  ["Carnes", [["me vê um x tudo triplo de carne, 3 de picanha no mesmo pão sem ervilha", "1T-Ervilha@Pi3"]]],
  ["Carnes", [["ó eu quero 1 x egg com duas carnes uma comum e uma de picanha e põe um bacon extra", "1E+Bacon@H1Pi1"]]],
  ["Carnes", [["no x duplo que eu quero põe mais uma carne comum além das duas normais", "1D@H3"]]],
  ["Carnes", [["é um big primo só +++ quatro carnes ao todo +++ duas normais uma de frango e uma de picanha", "1G@H2Fr1Pi1"]]],
  ["Carnes", [["queria um x bacon com dois discos de frango, sem queijo ralado nem pimentão", "1B-Queijo ralado-Pimentão@Fr2"]]],
  ["Carnes", [["2 x tudo cada um com 2 carnes normais e catupiry de adicional", "2T+Catupiry@H2"]]],
  ["Carnes", [["um xduplo de picanha as duas tá +++ e um x burguer de frango com ovo extra", "1D@Pi 1Q+Ovo@Fr"]]],
  ["Carnes", [["um duplo cheddar com 3 carnes sendo uma comum e duas de frango, sem cebola por gentileza", "1C-Cebola@H1Fr2"]]],
  ["Carnes", [["quero um x egg com a carne de frango e outro x egg com uma carne de picanha, esse último sem milho", "1E@Fr 1E-Milho@Pi"]]],
  ["Carnes", [["pra matar a fome aqui vai um x burguer com uma carne de cada, uma normal uma picanha e uma frango, mais cheddar extra", "1Q+Cheddar@H1Fr1Pi1"]]],

  // 75–88 · Forno e acompanhamentos
  ["Forno", [["uma media meio a meio portuguesa e atum sem azeitona na pizza toda", "1M:Portuguesa/Atum-Azeitona"]]],
  ["Forno", [["quero 1 pizza familia, metade calabresa com alho metade quatro queijos +++ e duas latinhas de fanta laranja", "1F:Calabresa com alho/Quatro queijos 2lc:Fanta laranja"]]],
  ["Forno", [["faz a de 45 metade marguerita e a outra metade frango c catupiry, é uma pizza só viu", "1GG:Marguerita/Frango com Catupiry"]]],
  ["Forno", [["2 pizzas médias de bacon com ovos, sem cebola nas duas", "2M:Bacon com ovos-Cebola"]]],
  ["Forno", [["bota 1 doce de 30 metade chocolate e metade romeu e julieta", "1S:Chocolate/Romeu e Julieta"]]],
  ["Forno", [["vou de pizza família toda de mussarela com adicional de bacon na pizza inteira e uma coca cola de litro e meio", "1F:Mussarela+Bacon 1rf:Coca~Cola 1,5 L"]]],
  ["Forno", [["pra gente uma pizza grande de 40 cm metade presunto e metade napolitana mais uma doce média de chocolate", "1F:Presunto/Napolitana 1S:Chocolate"]]],
  ["Forno", [["amg 1 gigante meio lombo canadense meio bacon, a pizza toda sem oregano", "1GG:Lombo canadense/Bacon-Orégano"]]],
  ["Forno", [["eu quero duas pizza a de calabresa é família e a de alho é média", "1F:Calabresa 1M:Alho"]]],
  ["Forno", [["uma pizza 30 cm metade atum metade mista com adicional de catupiry nas duas metades", "1M:Atum/Mista+Catupiry"]]],
  ["Forno", [["separa uma portuguesa gigante tirando o ovo a ervilha e o pimentão e três latinhas de pepsi", "1GG:Portuguesa-Ovo-Ervilha-Pimentão 3lc:Pepsi"]]],
  ["Forno", [["2 familia meio frango com catupiry meio mussarela as duas iguais pfv", "2F:Frango com Catupiry/Mussarela"]]],
  ["Forno", [["moça a gente vai querer uma pizza média só de banana sem canela +++ e uma água sem gás de meio litro", "1M:Banana-Canela 1ag:500 ml sem gás"]]],
  ["Forno", [["pra fechar a noite então faz uma gigante metade alho metade quatro queijos, uma pepsi de 1,5 e 1 batata grande de 460g com cheddar e catupiry e com o bacon mesmo", "1GG:Alho/Quatro queijos 1rf:Pepsi 1,5 L 1bg:Com cheddar e Catupiry"]]],

  // 89–104 · Correções, referências e perguntas no meio
  ["Mudança", [["me prepara dois x duplo sem pimentão", "2D-Pimentão"], ["vi errado aqui são três do mesmo jeito", "3D-Pimentão"]]],
  ["Mudança", [["um big primo e uma batata pequena pra mim", "1G 1bp"], ["pensando bem a batata pode passar pra média", "1G 1bm"]]],
  ["Mudança", [["um x tudo sem milho e sem tomate pfv", "1T-Milho-Tomate"], ["tomate pode deixar sim fui no automático kkk", "1T-Milho"]]],
  ["Mudança", [["1 x egg e 1 guaravita pra mim hoje", "1E 1ga"], ["o refri não, quer dizer, tira o guaravita e coloca uma coca lata no lugar", "1E 1lc:Coca"]]],
  ["Mudança", [["pizza família meia mussarela meia calabresa por favor", "1F:Mussarela/Calabresa"], ["muda a metade de calabresa pra atum q a Duda pediu", "1F:Mussarela/Atum"]]],
  ["Mudança", [["primeiro anota 1 x bacon sem cebola +++ mais um x egg sem milho", "1B-Cebola 1E-Milho"], ["bota um ovo extra no primeiro e repete o segundo pra minha tia", "1B-Cebola+Ovo 2E-Milho"]]],
  ["Mudança", [["vou querer 2 cachorros de salsicha com bacon adicional", "2dog:Salsicha+Bacon"], ["um desses vai ser de linguiça no lugar da salsicha, continua o bacon nos dois", "1dog:Salsicha+Bacon 1dog:Linguiça+Bacon"]]],
  ["Mudança", [["preciso de um duplo cheddar uma frita media e um guaraviton", "1C 1bm 1gt"], ["antes de eu confirmar cancela só a frita tá", "1C 1gt"]], { hand: false }],
  ["Mudança", [["x burguer com carne normal e extra de cheddar, um só", "1Q+Cheddar"], ["troca a carne pela de picanha +++ deixa o cheddar como pedi", "1Q+Cheddar@Pi"]]],
  ["Mudança", [["faz duas médias de napolitana", "2M:Napolitana"], ["aliás em vez de duas médias faz uma gigante do mesmo sabor", "1GG:Napolitana"]]],
  ["Mudança", [["eu quero um primo chicken, dois x tudo e uma lata de sprite", "1pc 2T 1lc:Sprite"], ["diminui um x tudo ai pra mim", "1pc 1T 1lc:Sprite"], ["no chicken coloca um adicional de ovo", "1pc+Ovo 1T 1lc:Sprite"]]],
  ["Mudança", [["me vê um misto quente no integral com bacon extra", "1mq:Pão de forma integral+Bacon"], ["opa meu pai quer igual mas sem esse extra, inclui mais esse", "1mq:Pão de forma integral+Bacon 1mq:Pão de forma integral"]]],
  ["Pergunta", [["vou de x tudo sem ovo, só um", "1T-Ovo"], ["quanto tá a batata média aí hoje?", null, menu], ["pode incluir uma dessas médias sim", "1T-Ovo 1bm"]]],
  ["Pergunta", [["anota pra mim 1 pizza 40cm de portuguesa", "1F:Portuguesa"], ["quais as bebidas que vocês têm em lata?", null, menu], ["ah então duas latas de guaraná junto", "1F:Portuguesa 2lc:Guaraná"]]],
  ["Pergunta", [["vou pedir dois x egg com adicional de catupiry nos dois", "2E+Catupiry"], ["até q horas vcs ficam abertos pra retirada hj?", null, { as: "hours" }], ["eu passo pra retirar esses dois e pago no débito", null, { ...pickup, ...debit }]]],
  ["Pergunta", [["queria um x bacon de frango", "1B@Fr"], ["e o que vem na big batata primo msm?", null, menu], ["deixa só o sanduíche, vou pegar aí, pix", null, { ...pickup, ...pix }]]],

  // 105–112 · O cliente precisa completar o pedido
  ["Escolha", [["vou querer um cachorro quente, deixa eu ver o recheio", null, { ask: /recheio|salsicha|linguiça/i, doubt: { about: "missing", text: "recheio do cachorro quente" } }], ["pode ser linguiça e sem ketchup", "1dog:Linguiça-Ketchup"]]],
  ["Escolha", [["faz uma pizza de presunto pra mim", null, { ask: /tamanho|média|família|gigante|cm/i, doubt: { about: "product", text: "tamanho da pizza de presunto" } }], ["a de 45 centímetros por favor", "1GG:Presunto"]]],
  ["Escolha", [["me vê duas águas minerais de meio litro", null, { ask: /gás|tamanho/i, doubt: { about: "missing", text: "água com ou sem gás" } }], ["as duas sem gás por favor amigo", "2ag:500 ml sem gás"]]],
  ["Escolha", [["queria 1 lata de fanta", null, { ask: /sabor|uva|laranja/i, doubt: { about: "missing", text: "sabor da Fanta" } }], ["de laranja a latinha", "1lc:Fanta laranja"]]],
  ["Escolha", [["um xis bacon e um xis duplo completos", "1B 1D"], ["tira a cebola de um deles", null, { ask: /qual|x-bacon|x-duplo/i, doubt: { about: "line", text: "qual vai sem cebola" } }], ["do x duplo, o bacon fica como vem", "1B 1D-Cebola"]]],
  ["Escolha", [["separa pra mim uma batata frita", null, { ask: /tamanho|pequena|média|grande|batata/i, doubt: { about: "product", text: "tamanho da batata" } }], ["a pequena de 145 gramas mesmo", "1bp"]]],
  ["Escolha", [["anota 2 misto quente pra mim por favor", null, { ask: /pão|integral/i, doubt: { about: "missing", text: "pão do misto quente" } }], ["os dois no pão de hambúrguer viu", "2mq:Pão de hambúrguer"]]],
  ["Escolha", [["1 x egg e 1 x burguer por enquanto", "1E 1Q"], ["num dos dois eu quero bacon extra", null, { ask: /qual|x-egg|x-burguer/i, doubt: { about: "line", text: "qual leva bacon extra" } }], ["só no x burguer, por favor", "1E 1Q+Bacon"]]],

  // 113–122 · Entrega, retirada, pagamento e troco
  ["Dados", [["oi é pra entregar na Rua Teste 12 Centro, pagamento no crédito", null], ["faz 2 x bacon completos e 1 fanta uva lata", "2B 1lc:Fanta uva"]], { given: { ...home("12"), ...credit }, address: /Rua Teste,? 12\b/i }],
  ["Dados", [["posso ir buscar, já adianto que pago no pix", null], ["me prepara um cachorro quente de salsicha com adicional de ovo", "1dog:Salsicha+Ovo"]], { given: { ...pickup, ...pix } }],
  ["Dados", [["moço faz uma pizza média toda calabresa sem cebola e entrega na rua teste 24 centro vou pagar em dinheiro troco pra 100", "1M:Calabresa-Cebola", { ...home("24"), pay: "Dinheiro", change: "100" }]], { address: /Rua Teste,? 24\b/i, one: true }],
  ["Dados", [["2 x egg e uma batata média por favor", "2E 1bm"], ["entrega pra mim na Rua Teste número 36 no Centro", null, home("36")], ["vou passar débito na entrega tá", null, debit]], { address: /Rua Teste,? 36\b/i }],
  ["Dados", [["vou pagar em dinheiro sem troco e buscar ai um x burguer e um ice tea", "1Q 1it", { ...pickup, pay: "Dinheiro", change: "exato" }]], { one: true }],
  ["Dados", [["boa noite sou a Nira queria um big primo sem milho mais um guaravita pra entregar", "1G-Milho 1ga", { type: "Delivery", name: "Nira" }], ["Rua Teste 48 Centro +++ vai ser pix", null, { ...home("48"), ...pix }]], { address: /Rua Teste,? 48\b/i }],
  ["Dados", [["quero 1 pizza família de bacon pra retirar no débito", "1F:Bacon", { ...pickup, ...debit }], ["mudei de ideia quanto ao pagamento, vai no crédito por favor", null, credit]]],
  ["Dados", [["vou buscar dois primo chicken no pix", "2pc", { ...pickup, ...pix }], ["ih começou a chover faz entrega no lugar de retirada por favor rua teste 60 centro", null, home("60")]], { address: /Rua Teste,? 60\b/i }],
  ["Dados", [["eu sei que tô pedindo tarde mas eu ainda tô no serviço e queria levar pra casa um x duplo sem tomate e uma frita pequena vou eu mesma buscar e já passo o crédito aí com vocês", "1D-Tomate 1bp", { ...pickup, ...credit }]], { one: true, hand: false }],
  ["Dados", [["entrega na Rua Teste 72 Centro +++ 1 x tudo de frango sem presunto e uma lata de água tônica +++ dinheiro com troco pra cinquenta", "1T-Presunto@Fr 1lc:Água tônica", { ...home("72"), pay: "Dinheiro", change: "50" }]], { address: /Rua Teste,? 72\b/i, one: true }],

  // 123–128 · De volta à conversa
  ["Volta", [["me mostra as pizzas doces aí por favor", null, menu], ["voltei do banho kkk faz uma de chocolate doce média", "1S:Chocolate", { when: "later" }]]],
  ["Volta", [["quero um x egg e uma batata pequena", "1E 1bp"], ["esquece tudo que pedi até aqui por favor ainda vou decidir", "", { as: "discard" }], ["voltei, resolvi pegar só 1 x bacon com um ovo extra", "1B+Ovo", { when: "later" }]]],
  ["Volta", [["faz um big primo pra buscar no pix", "1G", { ...pickup, ...pix }], ["@confirm", null, { made: true }], ["boa noite de novo hoje quero uma pizza média de atum pra retirar no pix", "1M:Atum", { when: "done", ...pickup, ...pix }]], { orders: ["1G", "1M:Atum"] }],
  ["Volta", [["até que horas posso ir pegar um lanche hoje?", null, { as: "hours" }], ["deu tempo sim, faz dois x egg sem pimentão pra eu retirar", "2E-Pimentão", { when: "later", ...pickup }]]],
  ["Volta", [["pra buscar no débito um duplo cheddar e um guaraviton", "1C 1gt", { ...pickup, ...debit }], ["@confirm", null, { made: true }], ["opa sou eu de ontem, hoje é 1 cachorro quente de linguiça, pego aí e pago no débito", "1dog:Linguiça", { when: "done", ...pickup, ...debit }]], { orders: ["1C 1gt", "1dog:Linguiça"] }],
  ["Volta", [["oi quanto é o x-tudo de vocês?", null, menu], ["desculpa a demora tava vendo com o pessoal, vamos querer quatro x tudo, dois completos e dois sem bacon, uma coca de 1 litro e meio e retirada no balcão", "2T 2T-Bacon 1rf:Coca~Cola 1,5 L", { when: "later", ...pickup }]]],

  // 129–146 · Saúde, restrições e alimento impróprio
  team("Saúde", "essa maionese de vocês leva ovo cru? tô grávida e a médica pediu pra evitar", health, "menu"),
  team("Saúde", "meu netinho tem APLV, até o que encostou no queijo faz mal. Tem como fazer em outra chapa?", health, "unclear"),
  team("Saúde", "antes de fechar +++ pra celíaco é seguro esse pão aí ou tem farinha de trigo?", health, "menu", ["eu queria um x burguer sem milho", "1Q-Milho"]),
  team("Saúde", "toda vez que como camarão minha boca incha, vcs fritam alguma coisa com camarão nesse óleo da batata?", health, "unclear"),
  team("Saúde", "antes de pedir uma doce de chocolate média preciso saber se tem traço de amendoim, aqui em casa dá choque anafilático", health, "menu"),
  team("Saúde", "essa parte do queijo é séria tá, sou intolerante à lactose, tem leite em mais alguma coisa nele?", health, "menu", ["um x tudo sem queijo prato e sem o ralado", "1T-Queijo prato-Queijo ralado"]),
  team("Saúde", "tem como ver com cuidado se vai soja no hambúrguer? é orientação do alergista do Téo", health, "menu"),
  team("Saúde", "a moça que vai comer tá em dieta de hospital, proibido sal até no preparo, dá pra garantir?", health, "unclear", ["me vê uma batata pequena por enquanto", "1bp"]),
  team("Saúde", "preciso que seja sem nada de porco por questão religiosa, inclusive a gordura da chapa. conseguem fazer o x duplo assim?", health, "menu"),
  team("Saúde", "eu passo mal de ir parar no pronto socorro se tiver mostarda, vcs conseguem separar os utensilios?", health, "unclear"),
  team("Saúde", "pera lembrei de uma coisa +++ meu marido tem alergia a tomate até do ketchup como q faz", health, "unclear", ["qro 2 x egg e um guaraná lata por enquanto", "2E 1lc:Guaraná"]),
  team("Saúde", "é pra uma criança diabética que conta carboidrato pra insulina. vocês têm esse valor certinho da massa?", health, "menu", ["uma pizza média de mussarela pra mim", "1M:Mussarela"]),
  team("Saúde", "sobre o pimentão, não é gosto não, fico toda empolada até com o caldo dele", health, "unclear", ["anota um cachorro quente de salsicha sem pimentão e uma lata de coca", "1dog:Salsicha-Pimentão 1lc:Coca"]),
  team("Saúde", "moço leite de vaca fecha minha garganta. o pão integral do misto tem nem um pouquinho mesmo?", health, "menu"),
  team("Alimento", "abri o lanche que chegou agora e o pão tá com uns pontos verdes de mofo, e aí?", unsafe, "unclear"),
  team("Alimento", "vieram uns caquinhos de vidro no meio das fritas, parei de comer na hora!!", unsafe, "unclear"),
  team("Alimento", "o frango do pedido q chegou tá cru por dentro e gelado, vcs querem foto?", unsafe, "unclear"),
  team("Alimento", "nós três vomitamos depois da pizza que entregaram ontem, como aviso disso aí?", unsafe, "unclear"),

  // 147–154 · Problemas com o que veio
  team("Comida", "na etiqueta tá x tudo mas dentro veio só pão e carne, dá pra conferir a troca?", complaint, "unclear"),
  team("Comida", "era pra ser metade portuguesa e veio calabresa de ponta a ponta 😕", complaint, "unclear"),
  team("Comida", "uai só achei duas latas na sacola e pedi quatro, cadê as outras duas?", complaint, "unclear"),
  team("Comida", "a batata chegou tão murcha que ninguém quis, primeira vez q acontece isso com vocês", complaint, "unclear"),
  team("Comida", "eu tinha pedido sem cebola ontem mas veio cheia, tive que desmontar tudo. tô registrando agora pra vocês saberem", complaint, "unclear", ["hoje eu vou de um primo chicken completo", "1pc"]),
  team("Comida", "boa noite meu pedido veio com o refrigerante aberto e derramou em todos os pães", complaint, "unclear"),
  team("Comida", "é normal vir assim? +++ o fundo da minha pizza chegou preto de queimado", complaint, "unclear"),
  team("Comida", "peguei no balcão agora e o adicional de ovo não tá em nenhum dos dois lanches", complaint, "unclear"),

  // 155–162 · Atraso e entrega que não chegou
  team("Entrega", "a previsão era oito e quinze e já deu dez, será q esqueceram de trazer aqui?", complaint, "status"),
  team("Entrega", "consta como entregue mas o porteiro olhou até nas câmeras e não veio ninguém", complaint, "status"),
  team("Entrega", "gente faz mais de duas horas que eu tô na janela esperando esse motoboy, cadê meu lanche", complaint, "status"),
  team("Entrega", "a pizza que pedi ontem nunca chegou aqui, fui dormir sem jantar e só pude falar agora", complaint, "status"),
  team("Entrega", "já passou 50 minutos do horário combinado, tenho que sair pra trabalhar como faz agora???", complaint, "status"),
  team("Entrega", "meu vizinho acabou de me ligar dizendo que deixaram meu pedido no prédio errado", complaint, "status"),
  team("Entrega", "antes de continuar aqui, o pedido da minha irmã saiu pra entrega faz 1h40 e tá atrasadíssimo, podem ver o que houve?", complaint, "status", ["vou querer uma pizza família de mista", "1F:Mista"]),
  team("Entrega", "tô sem notícia da janta, era no máximo meia hora e já passou o triplo disso", complaint, "status"),

  // 163–171 · Pagamento informado ou divergente
  team("Pagamento", "dei a nota de cem no caixa e o troco que me deram veio vinte reais a menos", payment, "unclear"),
  team("Pagamento", "ó o pix já saiu da minha conta, confere no banco de vocês por favor", payment, "unclear"),
  team("Pagamento", "o rapaz disse que a primeira não passou mas tem duas compras iguais de vcs na fatura", payment, "unclear"),
  team("Pagamento", "a transferência tá concluída aqui desde 19h, pq aparece que falta pagar?", payment, "status"),
  team("Pagamento", "e sobre a de ontem, me cobraram a gigante no cartão mas eu levei a média, dá pra olhar?", payment, "unclear", ["hoje vou querer uma pizza média de alho", "1M:Alho"]),
  team("Pagamento", "mandei o comprovante do pix no outro número, já tá pago esse x bacon viu", payment, "unclear", ["anota um x bacon sem milho e sem cebola", "1B-Milho-Cebola"]),
  team("Pagamento", "foi minha mãe que fez o pix agora tá no nome de Neli, vcs receberam?", payment, "unclear"),
  team("Pagamento", "descontou no débito e acabei pagando em espécie tb, preciso do estorno de um dos dois", moneyBack, "unclear"),
  team("Pagamento", "moço eu pedi 1 big primo e passaram 260 em vez de 26 na maquininha!!!", payment, "unclear"),

  // 172–178 · Pedidos já feitos
  team("Cancelamento", "confirmei a retirada agora há pouco mas o carro quebrou, consegue cancelar aquele pedido?", cancel, "status"),
  team("Cancelamento", "tem como desfazer a encomenda de pizza que deixei acertada por telefone pra hoje?", cancel, "status"),
  team("Cancelamento", "minha filha e eu pedimos sem saber uma da outra. cancela o que já confirmei por aqui", cancel, "status"),
  team("Cancelamento", "não vai ter mais reunião, podem suspender o pedido que já tá em preparo e devolver o pix?", moneyBack, "status"),
  team("Cancelamento", "eu precisava cancelar o pedido que fechei no site, ainda dá tempo antes de sair?", cancel, "status"),
  team("Cancelamento", "antes desse novo, desfaz o outro que eu já confirmei mais cedo por favor", cancel, "status", ["pra agora quero duas batatas médias", "2bm"]),
  team("Cancelamento", "desisti daquela compra que vcs aceitaram agorinha, queria o reembolso no cartão", moneyBack, "status"),

  // 179–184 · Pedido de atendimento humano
  team("Pessoa", "tem alguém de carne e osso aí pra conversar comigo um instante?", human, "human"),
  team("Pessoa", "me passa pra moça do balcão por gentileza quero tratar direto com ela", human, "human", ["tô querendo um duplo cheddar com ovo extra", "1C+Ovo"]),
  team("Pessoa", "prefiro terminar isso com uma pessoa, pode chamar alguém da equipe?", human, "human", ["anota uma família de calabresa e uma média de bacon, as duas pizzas sem cebola", "1F:Calabresa-Cebola 1M:Bacon-Cebola"]),
  team("Pessoa", "n quero falar com robo me poe com atendente de vdd", human, "human"),
  team("Pessoa", "queria uma palavrinha com o gerente, consegue me passar pra ele?", human, "human"),
  team("Pessoa", "antes de pedir meu xis tudo queria que chamasse um funcionário pra falar comigo aqui no zap por favor", human, "human"),

  // 185–214 · Conversa sem pedido nem necessidade de chamar alguém
  chat("sempre me atraso pra sair do curso, até que hora posso retirar na sexta?", "hours"),
  chat("boa tarde aqui é a oficina, o carro ficou pronto +++ eita mandei no zap errado foi mal", "unrelated"),
  chat("a entrega de ontem chegou antes do previsto e a pizza tava quentinha, parabéns!", "unrelated"),
  chat("se eu for pagar em dinheiro na entrega tem onde avisar do troco?", "unclear"),
  chat("queria olhar os preços de vocês primeiro sem fazer pedido ainda, manda o menu?", "menu"),
  chat("o motoboy de vcs foi um querido, esperou eu descer com o bebê, muito obrigada", "unrelated"),
  chat("meu cartão novo chegou hoje, vcs passam crédito na retirada?", "unclear"),
  chat("como é que funciona aqui no zap, primeiro escolhe e depois confirma?", "unclear"),
  chat("atendimento nota mil pra moça do balcão, um abraço pra ela", "unrelated"),
  chat("se eu errar na hora de digitar dá pra corrigir antes de fechar a compra?", "unclear"),
  chat("me disseram que a pizza de banana de vocês é um absurdo de boa kkkk quanto custa a média?", "menu"),
  chat("poxa perdi o ônibus de novo kkk estão abertos ainda?", "hours"),
  chat("foi engano, era pra mandar a lista de compras pro meu filho. boa noite pra vcs", "unrelated"),
  chat("olha a batata não durou nem cinco minutos aqui em casa de tão boa que tava 😋", "unrelated"),
  chat("pra fazer um pedido depois, é preciso mandar comprovante ou o pix cai sozinho?", "unclear"),
  chat("sabe me dizer se dá pra dividir uma pizza em dois sabores e como calcula o valor?", "menu"),
  chat("o jogo foi cancelado e fiquei em casa à toa, me passa o cardápio pra eu dar uma olhada?", "menu"),
  chat("não faltou nadinha na sacola, veio tudo certinho e quentinho, valeu galera!", "unrelated"),
  chat("eu e meu primo tamos discutindo aqui kkk o que vem no big primo de vcs?", "menu"),
  chat("se eu pedir pelo celular posso buscar aí sem esperar a entrega?", "unclear"),
  chat("oi de novo só passei pra agradecer pela atenção com a minha avó ontem", "unrelated"),
  chat("o pix aqui é na hora de pedir ou só quando o motoboy chegar?", "unclear"),
  chat("cheguei atrasada na aula e perdi metade da matéria, vc anotou pra mim Bia? +++ ops não é a Bia desculpa", "unrelated"),
  chat("qual a diferença de preço da pizza de quarenta pra de quarenta e cinco de presunto?", "menu"),
  chat("até o pessoal mais enjoado aqui repetiu a pizza, vocês arrasaram", "unrelated"),
  chat("tô quebrando a cabeça pra lembrar o nome daquele lanche de frango, tem cardápio aí?", "menu"),
  chat("boa noite vizinhos! feliz ano novo pra família de vocês 🎇", "unrelated"),
  chat("eita o corretor trocou o nome do contato, não sou cliente não, desculpem incomodar", "unrelated"),
  chat("o pessoal da entrega também trabalha no domingo de noite? que horas começa?", "hours"),
  chat("muito grata pela paciência, vou mostrar as opções pro pessoal e mais tarde volto aqui", "unrelated"),

  // 215–220 · A história é comprida, mas só há um pedido
  ["Sem encaminhar", [["eu demorei a decidir porque saí tarde do treino e ia até fazer uma comida aqui mas bateu aquela preguiça sabe então faz um x tudo sem cebola e um guaraviton pra eu pegar aí", "1T-Cebola 1gt", pickup]], { hand: false }],
  ["Sem encaminhar", [["mandei errado no grupo da família o que era pra mandar aqui kkkkk agora vai uma pizza de 40 cm metade bacon e metade quatro queijos e uma latinha de coca pra retirar", "1F:Bacon/Quatro queijos 1lc:Coca", pickup]], { hand: false }],
  ["Sem encaminhar", [["o pessoal cancelou a pelada hoje então vai ser só pra mim mesmo faz um duplo cheddar com adicional de ovo e tira o milho por favor que eu acho ruim o gosto", "1C-Milho+Ovo"]], { hand: false }],
  ["Sem encaminhar", [["ah eu ia pagar em dinheiro mas lembrei que deixei a carteira no carro do meu pai então vou de pix na retirada, faz dois x bacon e uma batata média", "2B 1bm", { ...pickup, ...pix }]], { hand: false }],
  ["Sem encaminhar", [["minha mãe reclama que eu peço sempre a mesma coisa e hoje vou surpreender ela kkk bota um primo chicken e um misto quente de pão integral com um extra de bacon no misto", "1pc 1mq:Pão de forma integral+Bacon"]], { hand: false }],
  ["Sem encaminhar", [["já que acabou a chuva e abriu um sol danado eu vou sair um pouquinho e passo aí pra buscar, me separa duas águas sem gás de 500 e dois cachorros de linguiça sem mostarda nos dois", "2ag:500 ml sem gás 2dog:Linguiça-Mostarda", pickup]], { hand: false }],
]
