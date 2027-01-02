import { normalize } from "../../../src/search.ts"

/** Written wrong often enough to be sure of, in Portuguese and in this trade. What two foods could mean is not here. */
const spelling: [RegExp, string][] = [
  // "+1 carne de picanha" is one more, and a plus is lost with the commas.
  [/(?<!\+)\+ *(?=(?:(?:\d|um|uma|dois|duas|tres|quatro) +)?(?:carne|disco|bife|blend)s?\b)/g, " mais "],
  // "N bota ervilha", before the rules about "não".
  [/\bn (?=(?:bot|coloc|quero|precis|pod|vem|tem|poe|ponh|gost)[a-z]*)/g, "nao "],
  [/\b(?:xis|chis|xiz|cheese|x)[ -]+(?=tud[ou]|bac|beic|beyc|eg|burg|dupl|frang|salad)/g, "x "], [/\bx ?tudu\b/g, "x tudo"], [/\bx ?tud(?:ao|inho)\b/g, "x tudo"], [/\bco(?:c|qu)inha\b/g, "coca"], [/\b(?:daquele jeito|no capricho|no grau|bem rechead[oa]s?)\b/g, ""], [/\bx ?eg\b/g, "x egg"],
  [/\bx ?burg(?:er|uer|ue|ers|uers)\b/g, "x burguer"], [/\bh?amburg(?:er|ue)(s?)\b|\bamburguer(s?)\b/g, "hamburguer$1$2"],
  [/\b(x?)(?:bacom|beicon|beycon|becon|baicon|baco)\b/g, "$1bacon"], [/\b(?:sebola|cebolla|ceboula)(s?)\b/g, "cebola$1"], [/\b(?:milo|milio|mio)\b/g, "milho"], [/\bervil(?:ia|a)(s?)\b/g, "ervilha$1"],
  [/\b(?:mu[sc]+arela|mozz?arela|mus+arella|mucarela)\b/g, "mussarela"], [/\bcalabr(?:eza|esaa|ezza)\b/g, "calabresa"], [/\bportugueza\b/g, "portuguesa"], [/\bcatupir[iy]\b/g, "catupiry"], [/\b(?:ch|x|s|c)h?edd?[ae]r?\b/g, "cheddar"], [/\bqueijinho\b/g, "queijo"], [/\btomat(?:i|inhos?)\b/g, "tomate"], [/\b(?:num|numa|em um|em uma|em 1) (?=d?el[ea]s (?:quero|poe|bota|coloca|tira|vai|sem|com)\b)/g, "um "], [/\bem vez de (?:so |apenas )?(?:um|uma|1|dois|duas|2)(?=\s*(?:$|[,.;!\n]))/g, ""], [/\btds?\b/g, "tudo"], [/\bvdd\b/g, "verdade"], [/\bq\b/g, "que"], [/\bovinhos?\b|\bovus?\b/g, "ovo"], [/\bhamburg(?:ao|inho|oes)\b/g, "hamburguer"], [/\bmilhinho\b/g, "milho"],
  [/\b(?:piza|pitza|pissa|pitsa)(s?)\b/g, "pizza$1"], [/\b(?:hot ?dog|dog|dogao|cachorrao)(?:s|oes)?\b/g, "cachorro quente"], [/\bling[uü]?i[cs]+a\b/g, "linguica"], [/\bsalxixa\b/g, "salsicha"],
  [/\b1\/2\b/g, "metade"], [/\blatinhas?\b/g, "lata"], [/\bnenhum[a]? (?:d[oa]s|d?eles|delas)? ?(dois|duas|tres|quatro)? ?(?:com|vem com|leva)\b/g, "todos sem"], [/\bsem (?:tirar|retirar) nada\b/g, ""], [/\bsem (?:por|colocar|botar|adicionar|incluir) /g, "sem "], [/\b(?:livre de|exceto|(?<!(?:coca|cola|guarana|pepsi|sprite|refri|lata|refrigerante) )zero|nada de|sem nada de|evit[ae]r?)(?= [a-z])/g, "sem"], [/\bnao (?:coloc[ae]|coloqu?em?|bot[ae]m?|ponham?|poe|inclu[ai]m?|quero com|leva|venham? com|vem com|vir com|(?:gosto|curto|suporto) (?:muito )?d[eoa]s?|gosto muito d[eoa]s?|(?:como|come|comem|curto|curte|suporto|suporta|gosta d[eoa]s?)|pode (?:ter|vir com)|precisa (?:de|por|vir com))\b|\b(?:odeio|detesto|dispenso)\b/g, "sem"],
  [/\b([a-z]{3,}) (?:pode|pode vir|pode ficar|fica|continua)(?=\s*(?:$|[,.;!]))/g, "com $1"],
  // "Só a cebola que tira, milho pode": the verb after what it takes off.
  [/\b(?:so )?[oa]s? ([a-z]{3,}) (?:que |pode |podem |e pra |e para )(?:tira|tirar|tirem|retirar)\b[ ,;.]*(?=(e |tambem\b|por favor|pf\b|$)?)(?![oa]s? )/g, "sem $1 "],
  // "Dois sem ervilha, sendo que um também sem milho".
  [/\bsendo que (?=(?:um|uma|1|dois|duas)\b)/g, ""], [/\b(um|uma|1) (?:(?:d?eles|d?elas) )?tambem (?=sem |com )/g, "$1 "],
  // "Cem tomate", and never "cem reais".
  [/\bcem (?=[a-z]{4,})(?!reais|conto)/g, "sem "],
  // "X egg s cebola" and "um c cheddar". Alone at the end, "s" is a yes.
  [/\bs (?=[a-z]{3,})/g, "sem "], [/\bc (?=[a-z]{3,})/g, "com "], [/\bbatatinhas?\b/g, "batata"],
  [/\b(?:um|1) litro e meio\b/g, "1 5 litro"], [/\btreis\b/g, "tres"], [/\bqro\b/g, "quero"], [/\bpix(?:zinho|inho)\b/g, "pix"], [/\bmsma\b/g, "mesma"], [/\bmsmo?\b/g, "mesmo"], [/\btbm?\b/g, "tambem"],
]
/** The same words without accents, spelled as on the menu. Apply it to both sides of a comparison. */
export const spelled = (text: string) => spelling.reduce((said, [how, word]) => said.replace(how, word),
  normalize(text).replace(/\bs\/(?=\s*[a-z])/g, "sem ").replace(/\bc\/(?=\s*[a-z])/g, "com ").replace(/\bp\/(?=\s*[a-z])/g, "para ")).replace(/ {2,}/g, " ")

const set = (words: string) => new Set(words.split(" "))
/** Courtesy and glue around a short answer. A word missing here sends the message to be read whole. */
export const courtesy = set("e eh entao vai vou ser seria quero queria prefiro pode pra para p por pro a o ao no na em de do da ai la aqui mesmo eu ele sera to vamos so bom ta certo ok beleza blz isso favor pf pfv pfvr pfvor obrigado obrigada valeu vlw amigo amiga prima primo minha meu moco moca")
const paying = set("pagar pago pagamento te via passa passar cartao pix dinheiro especie credito debito maquininha")
const picking = set("retirar retirada retiro buscar busco pegar pego passo loja balcao viagem levar levo irei comer casa"), bringing = set("entrega entregar entregue delivery manda mandar traz trazer casa")
/** Whether the words say only how it goes, or how it is paid. Everything else in them makes it null. */
export function howItGoes(text: string): { type?: "Pickup" | "Delivery"; pays: boolean; exact: boolean } | null {
  // "No crédito e busco aí, tá?" tells it, and only asks for a yes.
  text = text.replace(/[\s,]*\b(?:t[aá](?: bom)?|ok|okay|certo|blz|beleza|viu|pode ser|n[eé])\s*[?？]+\s*$/iu, "")
  if (/[?？]/u.test(text)) return null
  const said = spelled(text).replace(/\bpara comer em casa\b|\bpra comer em casa\b/g, "").replace(/[^a-z0-9$.,]+/g, " ").replace(/[.,](?!\d)/g, " ").trim(), words = said.split(" ").filter(Boolean)
  const money = /\b(troco|nota)\b/.test(said), known = (w: string) => courtesy.has(w) || paying.has(w) || picking.has(w) || bringing.has(w) || /^(troco|trocado|certinho|exato|sem)$/.test(w) || (money && /^(r\$)?\d{1,4}([.,]\d{1,2})?$|^(nota|reais|uma)$/.test(w))
  if (!words.length || !words.every(known) || (words.includes("sem") && !/\bsem troco\b/.test(said))) return null
  const pickup = /\b(retirar|retirada|retiro|buscar|busco|pegar|pego|balcao|levar|levo)\b/.test(said), brought = /\b(entrega|entregar|entregue|delivery)\b|\b(manda|mandar|traz|trazer)\b.*\bcasa\b/.test(said)
  if ((pickup && brought) || (!pickup && !brought && /\b(manda|mandar|traz|trazer|casa|viagem|passo|irei)\b/.test(said))) return null
  const pays = /\b(pix|dinheiro|especie|credito|debito|troco)\b/.test(said)
  // "Cartão" alone still has to be asked about.
  if (!pays && /\bcartao\b/.test(said)) return null
  const exact = /\b(trocado|certinho|exato|sem troco)\b/.test(said)
  return pickup || brought || pays || exact ? { ...(pickup ? { type: "Pickup" as const } : brought ? { type: "Delivery" as const } : {}), pays, exact } : null
}

const ordinals: Record<string, number> = { primeiro: 1, primeira: 1, "1o": 1, "1a": 1, segundo: 2, segunda: 2, "2o": 2, "2a": 2, terceiro: 3, terceira: 3, "3o": 3, "3a": 3, quarto: 4, quarta: 4, ultimo: -1, ultima: -1 }
export const ordinal = (word: string): number | undefined => Object.hasOwn(ordinals, word) ? ordinals[word] : undefined
/** "O segundo", "quero a primeira opção" and "a última", and nothing else. Which of the choices shown it is, from zero. */
export function whichShown(text: string, count: number): number | null {
  const words = spelled(text).replace(/[^a-z0-9]+/g, " ").trim().split(" "), found = words.flatMap(w => ordinal(w) ?? [])
  if (found.length !== 1 || !words.every(w => ordinal(w) !== undefined || courtesy.has(w) || /^(opcao|esse|essa|item)$/.test(w))) return null
  const at = found[0] < 0 ? count - 1 : found[0] - 1
  return at >= 0 && at < count ? at : null
}

const closing = /^(obrigad[oa]|obg|brigad[oa]|valeu|vlw|agradeco|igualmente|aguardo|aguardando|esperar)$/
/** "Estou aguardando" is not here: it asks how long. */
const polite = set("ok okay ta bom boa show beleza blz entendi sim certo otimo muito entao prima primo amigo amiga gente viu pf pfv por favor noite tarde dia semana eu que no to fico vou ficar pra vcs voces vc voce tambem tb de nada")
/** Said to close a conversation, in the many ways these customers do it. */
export const isThanks = (text: string) => {
  const said = normalize(text).replace(/[🙏👍]+/gu, " obrigado ").split(/[^a-z0-9]+/).filter(Boolean)
  return said.some(w => closing.test(w)) && said.every(w => closing.test(w) || polite.has(w))
}
