import { normalize } from "../../../src/search.ts"

/**
 * What a message is about when only a person can answer it: health, money already sent, something already ordered, or
 * asking for a person. Found by kinds of word used together and in any order, because nobody can list every sentence. When
 * in doubt about health it calls the team. A subject that is only named, denied or imagined is not one.
 */
const abbreviated: [RegExp, string][] = [[/\bn (?=[a-z])/g, "nao "], [/\bq\b/g, "que"], [/\bqm\b/g, "quem"], [/\bvcs\b/g, "voces"], [/\bvc\b/g, "voce"], [/\bpgto\b/g, "pagamento"], [/\bcmg\b/g, "comigo"], [/\bdnv\b/g, "de novo"], [/\bto\b/g, "estou"], [/\bta\b/g, "esta"], [/\bng(?:m|uem)\b/g, "ninguem"]]
const plain = (body: string) => abbreviated.reduce((said, [how, word]) => said.replace(how, word), normalize(body))
/** Pieces that say one thing each. What is imagined in one says nothing of the next. */
const clauses = (text: string) => text.split(/[,;.!?\n]+| mas | porem /).map(c => c.trim()).filter(Boolean)
/** "Se eu for pagar", "preciso mandar", "posso fazer": nothing happened yet. */
const imagined = /\b(?:se (?:eu|for|a gente|precisar|quiser|fizer|pagar)|for (?:pagar|fazer|mandar)|precis\w+|tem que|tenho que|vou|vamos|posso|podemos|pode|poderia|quando|aceitam?|da pra|da para|quero|queria)\b/

/** "Não é alergia, só acho ruim" and "ninguém tem alergia". What comes after them still counts. */
const allThere = /\bnao (?:faltou|falta|faltava|esqueceram|esqueceu)(?: de)? (?:nada|nadinha)\b/g
const denied = /\b(?:nao (?:e|eh|foi|sou|somos|tenho|tem|temos|ha) (?:por )?(?:causa de )?|ninguem (?:aqui )?(?:e|tem) |sem )(?:nenhum[a]? |nada de |ter )?(?:alerg\w+|intoleran\w+|restric\w+|dieta)\b/g
export const undenied = (body: string) => normalize(body).replace(/\bn (?=[a-z])/g, "nao ").replace(denied, " ").replace(allThere, " ").replace(eaten, " ")
  // Somebody else complains, of them and not of us.
  .replace(/\breclama\w* (?:que|quando|se|porque) eu (?:sempre |so )?(?:pec\w+|com[oa]|gast\w+|compr\w+)\b/g, " ")
/** What the body does. Beside a food or not, somebody has to look at it. */
const reaction = /\b(?:inch(?:a|o|ou|ei|ado|ada|aco|ar|am|aram)|empol\w+|urticaria|sufoc\w+|falta de ar|choque anafilatico|epipen|adrenalina|placas? (?:vermelhas?|na pele)|garganta (?:fech\w+|trav\w+|coc\w+)|(?:fech\w+|trav\w+|coc\w+)(?: \w+)? garganta|(?:lingua|boca|pele|corpo|labios?|rosto)(?: \w+)? (?:coc\w+|ard\w+|formig\w+|pinic\w+))\b/
/** Rarely on a menu, and asked about for only one reason. */
const allergen = /\b(?:gergelim|mariscos?|moluscos?|sulfitos?|glutamato|corantes?|conservantes?|lecitina|caseina|fenilalanina|latex)\b/
const illness = /\b(?:rim|rins|renal|figado|colesterol|triglicer\w+|gastrite|refluxo|ulcera|crohn|colite|fenilcetonuria|imunossuprim\w+|imunidade baixa|quimio\w*|transplant\w+|bariatrica|sodio|glicose|insulina)\b/
const ordered = /\b(?:medic[oa]|doutora?|nutricionista|nutri|alergista|pediatra|hospital|exame)\b/, forbids = /\b(?:proib\w+|cort(?:ou|aram)|vet(?:ou|aram)|mand(?:ou|aram)|liber(?:ou|aram|a)|recomend\w+|pediu|falou|disse|evit\w+|control\w+|nao (?:posso|pode))\b/
export const aboutHealth = (body: string) => { const text = undenied(body); return reaction.test(text) || allergen.test(text) || illness.test(text) || (ordered.test(text) && forbids.test(text)) }

const money = "(?:pix|transferencia|pagamento|pgto|deposito|boleto|valor|dinheiro|chave|link|cartao|credito|debito|conta|comprovante|reais|(?:os|uns) \\d{2,4}(?:[.,]\\d\\d)?)"
const sent = "(?:mandei|mandou|mandamos|enviei|enviou|fiz|fez|fizemos|passei|passou|caiu|cairam|saiu|sairam|entrou|entraram|recebeu|receberam|compensou|efetuei|efetuou|realizei|realizou|concluiu|debitou|debitaram|descontou|descontaram)"
/** "Meu pai fez a transferência", "mandei os 38 na chave" and "já caiu os 39?". Never "fiz o pedido pelo link". */
const moved = new RegExp(`\\b${sent}\\b(?! (?:o |a |um |uma |meu |minha |esse |essa )?(?:pedido|encomenda|endereco|localizacao|mensagem|foto|audio|cadastro))(?: \\S+){0,4}? ${money}(?!\\S)|(?<!\\S)${money}(?: \\S+){0,3}? ${sent}\\b`)
const paid = /\b(?:paguei|pagou|pagamos|quitei|quitou|quitamos|transferi|transferiu|depositei|depositou)\b/
export const aboutPaid = (body: string) => clauses(plain(body)).some(c => { const found = paid.exec(c) ?? moved.exec(c); return !!found && !imagined.test(c.slice(0, found.index)) })
/** "Precisa mandar comprovante se eu for pagar no balcão?" asks how it works. */
export const receiptOnlyAsked = (body: string) => { const all = clauses(plain(body)).filter(c => /\bcomprovante\b/.test(c)); return all.length > 0 && all.every(c => imagined.test(c) && !/\b(?:segue|mandei|enviei|esta ai)\b/.test(c)) && !aboutPaid(body) }

const clock = /\b\d{1,2}(?::\d\d| ?h(?:oras?|rs?)?(?:\d\d)?)\b/
const delivery = /\b(?:entreg\w*|motoboy|motoqueiro|pedido|lanches?|pizzas?|comida|encomenda|rua|portao|portaria|app|aplicativo)\b/
/** Late, lost or not all there: of something ordered before, and never of the order being written. */
export function aboutDelivery(body: string) {
  const text = plain(body).replace(allThere, " ")
  return (/\b(?:disse\w*|falaram|falou|promet\w+|era p(?:a)?ra|previsao|combin\w+|marc(?:aram|ou))\b/.test(text) && clock.test(text) && /\b(?:ja|ainda|agora|esperando|nada)\b/.test(text))
    || (/\b(?:esperando|aguardando|espero)\b/.test(text) && /\b(?:ainda|ate agora|portaria|portao|faz tempo|tempao|cansad[oa]|desde)\b/.test(text) && !/\b(?:cardapio|menu|resposta|minha? (?:esposa|marido|mae|pai|amig[oa]))\b/.test(text))
    || (/\b(?:ninguem|nao|nunca|nem)(?: \w+){0,2} (?:apareceu|chegou|veio|entregou|trouxe|tocou|chegaram|vieram)\b/.test(text) && delivery.test(text))
    || (/\b(?:cade|onde (?:esta|foi parar|ficou)|falt(?:a|ou|ando|aram))\b/.test(text) && /\b(?:que (?:eu |a gente |nos )?(?:pedi|pedimos|comprei|paguei)|acab(?:ou|aram) de (?:vir|chegar)|chegou|chegaram|veio|vieram)\b/.test(text))
}

const giveUp = /\b(?:cancel\w+|desist\w+|desfaz\w*|desfac\w+|anul\w+|da baixa|nao (?:manda|mande|mandem|envia|enviem|quero) mais)\b/
/** Made somewhere else or some time ago. "Cancela a batata" is of the order being written. */
const settled = /\b(?:fechei|confirmei|comprei|finalizei|acabei de (?:fechar|confirmar|comprar|pagar|finalizar)|pedido (?:numero |n |#)?\d+|(?:no|pelo|do) (?:site|app|aplicativo|telefone|totem|ifood)|por telefone|ontem|(?:pedido|compra|encomenda|entrega) que (?:eu )?(?:fiz|mandei))\b/
export const aboutCancel = (body: string) => { const text = plain(body); return giveUp.test(text) && settled.test(text) }

const link = "(?:(?:me|ai|ca|logo|direto|com|pra|para|pro|a|o|um|uma|algum|alguma|por|pelo|pela|outra|outro) )*"
const somebody = "(?:alguem|pessoa|gente|atendente|gerente|don[oa]|moc[oa]|rapaz|menin[oa]|mulher|homem|responsavel|funcionari[oa]|cozinheir[oa]|humano|equipe|quem (?:esta|fica|cuida|atende|trabalha|manda|resolve))"
const calls = new RegExp(`\\b(?:pass(?:a|ar|e)|transfer(?:e|ir)|encaminh\\w+|cham(?:a|ar|e|em)) ${link}${somebody}\\b|\\b(?:falar|conversar|falo|atendid[oa]|atendimento) ${link}${somebody}\\b|\\b(?:poe|bota|coloca|cade|quero|preciso de) (?:um |uma |o |a )?(?:alguem|atendente|humano|responsavel|gerente|don[oa])\\b|\\bpessoa (?:de verdade|real|de carne|humana)\\b|\\bcarne e osso\\b|\\batendimento (?:humano|pessoal)\\b|\\btem alguem (?:de verdade|da loja|do restaurante|pra (?:falar|atender)|que possa)\\b`)
export const asksForPerson = (body: string) => calls.test(plain(body))
/** "É robô ou humano?" asks who is answering, and wants nobody else. */
export const asksWhoAnswers = (body: string) => { const text = plain(body); return /\b(?:robo|bot|maquina|ia|automatico|inteligencia artificial)\b/.test(text) && (/\bou\b.*\b(?:humano|pessoa|gente|atendente|alguem)\b/.test(text) || /\b(?:humano|pessoa|gente|atendente|alguem)\b.*\bou\b/.test(text) || /^(?:oi |ola |ei )?(?:isso |aqui |voce |voces )?(?:e|eh|sao|estou falando com|falo com) (?:um |uma )?(?:robo|bot|maquina|ia)\b(?: (?:que|quem) .{0,40})?[ ?]*$/.test(text)) && !asksForPerson(body) }
/** "O gerente do meu trabalho" is nobody here. */
export const someoneElse = (body: string) => /\b(?:meu|minha|nosso|nossa) (?:gerente|atendente)\b|\b(?:gerente|atendente)(?: \w+){0,2} (?:trabalho|servico|banco|empresa|escritorio|firma|loja ao lado|predio|condominio)\b/.test(plain(body)) && !asksForPerson(body)

const praise = /\b(?:quentinh\w+|gostos\w+|delicia\w*|delicios\w+|otim[oa]s?|maravilh\w+|perfeit\w+|top|amei|amamos|adorei|adoramos|caprichad\w+|parabens|excelente|nota (?:10|dez|mil)|(?:muito|tao) bo[ma]s?|bo[ma] demais|arras(?:ou|aram)|(?:tudo|td) cert\w+|(?:foi|foram|sao|e) (?:um |uma |uns |umas |muito )?querid[oa]s?|rapidinho|sensacional)\b/
/** "Não durou cinco minutos" and "não sobrou nada" are of food that was good. */
const eaten = /\bnao (?:durou|sobrou)(?: (?:nem|nada|nadinha))?\b/g
const spoiled = /\b(?:pessim\w+|horriv\w+|nojent\w+|dur[oa]s?|murch\w+|crua?s?|queimad\w+|revirad\w+|derram\w+|aberto|mof\w+|cabelos?|azed\w+|troc\w+|cobr\w+|cancel\w+|mas|porem|so que|nao|nem|errad\w+|fri[oa]s?|gelad[oa]s?|falt\w+|atras\w+|demor\w+|ruim|ruins|pena|cade|esquec\w+|sem|queria)\b|\?/
/** Only thanks or praise for what came. */
export const onlyPraise = (body: string) => { const text = normalize(body).replace(allThere, " ").replace(eaten, " "); return praise.test(text) && !spoiled.test(text) }
/** Kind words, alone no proof of anything: "obrigada, mas veio frio" has them too. */
export const warm = (body: string) => { const text = normalize(body); return praise.test(text) || /\b(?:amei|amo|amor|obrigad\w+|valeu|grat[oa]|educad\w+|gentil\w*|simpatic\w+|atencios\w+|carinho\w*|querid\w+|(?:de|tao) (?:bo[ma]|gostos\w+|educad\w+)|medalha|abraco)\b/.test(text) }
