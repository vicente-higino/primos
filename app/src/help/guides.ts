import { listFeatures, type View } from "../features.ts"
import type { Access, Permission } from "../permissions.ts"
import { officeGuides } from "./office.ts"
import { matchesAll, normalize, searchTerms } from "../search.ts"

/**
 * The staff's guides. A guide is one task in a few steps, with the names of buttons and fields between ** exactly as
 * the screen shows them: tests/help.test.ts fails when one no longer exists. Change the guide with the screen.
 */
export type Guide = {
  id: string
  title: string
  /** Where it helps, as in the ids of features.ts. A view alone covers all its tabs. "account" is the account menu. */
  at: readonly string[]
  /** Any one of these permissions. Without it, whoever opens the place. */
  any?: readonly Permission[]
  steps: readonly string[]
  /** What to do when it does not work. */
  wrong?: string
  /** Other names people may type. Never shown. */
  words?: string
}

const list = [
  // Pedidos
  { id: "new-order", title: "Fazer um pedido", at: ["orders", "cash"], any: ["orders.create"], words: "novo venda mesa balcão retirada comanda", steps: [
    "Toque em **Novo pedido**.",
    "Toque nos produtos e escolha as opções. Para a cozinha, toque em uma frase ou escreva a observação.",
    "Em **Dados**, escolha o **Tipo** e toque no número da mesa, ou escreva o nome.",
    "Confira os itens e o total em **Pedido**. Se aparecer **Combina com este pedido**, ofereça ao cliente e toque no que ele quiser.",
    "Toque em **Adicionar à fila** para cobrar depois. Se aparecer **Pagar**, ele salva o pedido e já abre o recebimento.",
  ], wrong: "Se aparecer **Completar item**, falta uma escolha. Se a conexão cair no envio, tente de novo: o pedido não será duplicado." },
  { id: "faster-items", title: "Montar os itens com menos toques", at: ["orders", "cash", "delivery"], any: ["orders.create"], words: "rápido atalho lata sabor refrigerante pizza metade duplicar separar desfazer igual diferente", steps: [
    "Toque direto no sabor ao lado do produto, como **Coca** ao lado de **Lata**. Na pizza de dois sabores, toque em **Meio a meio** ao lado dela.",
    "Para mais um igual, toque em **+**. Para mais um parecido, toque em **Duplicar** e mude só a cópia.",
    "Se um de vários é diferente, abra o item, toque em **Separar 1** e mude só esse.",
    "Errou nas opções? **Voltar ao padrão** deixa o item como no cardápio e mantém o sabor escolhido.",
    "**Desfazer** traz de volta o último item removido ou o que estava antes do padrão.",
    "No computador, digite o começo do nome e Enter. Com 2x antes, como 2x coca, entram dois.",
  ], wrong: "Se a busca corrigir uma palavra e sobrar mais de um produto, Enter não adiciona: toque no certo." },
  { id: "new-delivery", title: "Fazer um pedido de entrega", at: ["orders", "delivery"], any: ["orders.create"], words: "telefone endereço taxa", steps: [
    "Em Entregas, toque em **Nova entrega**. Em Pedidos, use **Novo pedido** e, em **Dados**, o tipo **Entrega**.",
    "Em **Dados**, digite o telefone com DDD. Se o cliente já tiver cadastro, toque em **Usar cadastro**, ou em **Repetir** no pedido que ele quer de novo.",
    "Confira o endereço e a taxa de entrega.",
    "Escolha os produtos e toque em **Continuar**.",
    "Escolha o **Recebimento** e toque em **Adicionar à fila**.",
  ], wrong: "Se aparecer **Revisar entrega**, falta algo no endereço, na taxa ou no prazo. Se aparecer **Quem está pedindo?**, o telefone é de mais de uma pessoa: pergunte o nome e toque nele." },
  { id: "find-order", title: "Achar um pedido antigo", at: ["orders"], words: "histórico buscar ontem", steps: [
    "Toque em **Histórico**.",
    "Escolha o dia ou toque em **Todos os dias**.",
    "Busque pelo número, nome ou telefone.",
    "Toque no pedido para ver os detalhes ou usar **Repetir pedido**.",
  ] },
  { id: "hand-over", title: "Entregar um pedido pronto no balcão", at: ["orders"], any: ["orders.create"], words: "finalizar concluir retirada", steps: [
    "Em Pedidos, toque em **Pronto** para ver o que ainda aguarda retirada ou saída. Em **Todos**, veja também as entregas em rota ou com acerto pendente.",
    "Confira o número e os itens com o cliente.",
    "Se ainda falta pagar, toque em **Receber e finalizar**.",
    "Se já está pago, toque uma vez em **Finalizar pedido** e confira o número na confirmação.",
  ], wrong: "Se nenhum dos dois aparecer em um pedido a receber, peça a quem opera o caixa." },
  { id: "paper-ready", title: "Marcar um pedido como pronto sem telas na cozinha", at: ["orders", "delivery"], any: ["orders.create", "delivery.dispatch"], words: "comanda papel impressora kds finalizar sem preparar", steps: [
    "Vale quando a cozinha trabalha **Só comandas**. As comandas saem sozinhas quando o pedido entra na fila.",
    "Quando a comida sair, toque em **Pronto** no pedido, em Pedidos ou Entregas. Quem vai retirar é avisado nessa hora.",
    "Na mesa, o **Pronto** é opcional: toque em **Receber e finalizar** ou, se já pagou, em **Finalizar pedido**.",
    "Na entrega, escolha o entregador e toque em **Registrar saída**. O pedido fica pronto junto.",
  ], wrong: "Se faltar a mesa ou o nome na conferência, preencha **Nome ou identificação** no pedido. Se aparecer **Não imprimiu**, a cozinha não recebeu aquela comanda: toque em **Imprimir de novo**. Em **Confira se saiu no papel**, olhe a impressora antes; se saiu, toque em **Saiu no papel**. Esses avisos aparecem também com telas na cozinha. Em **Impressora pausada**, a comanda espera: ative a impressora em Gestão → Impressoras." },
  { id: "edit-order", title: "Corrigir um pedido", at: ["orders", "cash", "delivery"], any: ["orders.editOpen", "orders.editAny"], words: "alterar mudar item acrescentar editar", steps: [
    "Abra o pedido e toque em **Editar pedido**.",
    "Mude os itens. Nome, endereço e pagamento ficam em **Dados**.",
    "Toque em **Revisar correção** e confira o novo total.",
    "Toque em um motivo, ou escreva outro, e em **Salvar correção**.",
  ], wrong: "Sem o botão, o pedido já começou, foi pago ou saiu para entrega. Peça a um gerente." },
  { id: "cancel-order", title: "Cancelar um pedido", at: ["orders", "cash", "delivery"], any: ["orders.cancel", "orders.editOpen"], words: "desistiu", steps: [
    "Abra o pedido e toque em **Cancelar pedido**.",
    "Toque em um motivo ou escreva outro.",
    "Se o pedido já foi pago, confira o valor a devolver.",
    "Em **Devolver ao estoque**, marque só o que voltou intacto.",
    "Toque em **Confirmar cancelamento**.",
  ], wrong: "Se a tela pedir aprovação, toque em **Quem aprova** no nome da pessoa e peça para ela digitar o PIN. Só aparece quem já criou um PIN." },
  { id: "leftovers", title: "Embalar as sobras de uma mesa", at: ["orders"], any: ["orders.create"], words: "caixa levar resto embalagem viagem", steps: [
    "Em Pedidos, abra o pedido da mesa. Se já terminou, ele está no **Histórico**.",
    "Toque em **Embalar sobras**.",
    "Confira a embalagem e a quantidade.",
    "Toque em **Registrar**. A caixa sai do estoque na hora.",
  ], wrong: "O botão só aparece em pedidos para comer aqui. Pedidos para levar e entregas já descontam a embalagem sozinhas." },
  { id: "refund", title: "Reembolsar um pedido", at: ["orders", "cash"], any: ["orders.refund", "orders.editOpen"], words: "devolver dinheiro estorno reembolso", steps: [
    "O caixa precisa estar aberto.",
    "Em Pedidos, toque em **Histórico**, abra o pedido e toque em **Reembolsar**. No Caixa, use **Reembolsar pedido** e escolha o pedido.",
    "Confira o valor e toque em um motivo, ou escreva outro.",
    "Devolva o dinheiro ao cliente na forma em que ele pagou.",
    "Marque que já devolveu e toque em **Registrar reembolso**.",
  ], wrong: "O Primos só registra: Pix e cartão são devolvidos no banco ou na maquininha. A exceção são os pagamentos da loja online pelo Mercado Pago, que têm **Devolver pelo Mercado Pago**." },

  // Pedidos online
  { id: "whatsapp-answer", title: "Responder um cliente no WhatsApp", at: ["messaging"], any: ["messaging.reply"], words: "conversa atendente humano alergia fila assumir respostas prontas robô azul quem atende próxima seguinte", steps: [
    "Em **WhatsApp**, comece por **Precisam da equipe**. Alergias vêm antes, e depois quem espera há mais tempo. Quem escreve de novo depois da sua resposta volta para lá.",
    "Em azul e com o robô, quem atende é o atendente virtual. Toque em **Assumir atendimento** para ele parar. O que o cliente avisou, como uma alergia, fica no alto até o pedido ser registrado.",
    "Escreva em **Resposta**, ou escolha em **Respostas prontas** e confira. Toque em **Enviar** ou aperte Enter. Shift+Enter pula uma linha. Se responder pelo celular, ele também para sozinho.",
    "Para mudar ou cancelar um pedido já confirmado, confira o número em **Pedidos**. Para mudar ou anotar um rascunho, toque em **Corrigir pedido** ou **Montar pedido**.",
    "Depois de responder, toque em **Próxima conversa** para abrir quem espera há mais tempo e não está com um colega.",
    "Em **Mais opções**, toque em **Não precisa responder**, **Devolver à fila** ou **Voltar ao atendente virtual**. Ele volta sozinho 2 horas após a última resposta da equipe.",
  ], wrong: "Passadas 24 horas da última mensagem do cliente, o WhatsApp não aceita a resposta. Ligue para o número no alto da conversa." },
  { id: "whatsapp-closed", title: "Entender por que o WhatsApp responde que está fechado", at: ["messaging", "cash"], any: ["messaging.view", "cash.operate", "cash.allShifts"], words: "horário aberto caixa atendente virtual não aceita pedido", steps: [
    "O atendente do **WhatsApp** só recebe pedidos com um caixa aberto e dentro do horário publicado da loja online.",
    "Se o aviso disser **Nenhum caixa aberto**, toque em **Abrir caixa** no **Caixa**.",
    "Se disser **Fora do horário**, confira os dias e horas em **Gestão → Loja online → Horários**. Depois publique em **Situação**.",
    "Quando o aviso sumir, o atendente já recebe pedidos. O cliente precisa escrever de novo.",
  ], wrong: "Fechado, ele só recusa pedidos. Cardápio, preços, taxa de entrega, horário, endereço e formas de pagamento continuam sendo respondidos." },
  { id: "whatsapp-correct", title: "Corrigir ou registrar um pedido do WhatsApp", at: ["messaging"], any: ["messaging.reply"], words: "editar tirar remover item mudar trocar errado manual montar enviar cozinha", steps: [
    "Em **WhatsApp**, abra a conversa e toque em **Corrigir pedido**. Sem nada anotado, o botão é **Montar pedido**.",
    "Mude, tire ou acrescente itens. Confira entrega, endereço e pagamento. As mensagens ficam ao lado ou em **Conversa**, e os endereços usados em **Endereços anteriores**.",
    "Toque em **Conferir pedido** e leia os avisos do cliente, como uma alergia. Para continuar depois sem enviar nada, toque em **Salvar rascunho**.",
    "Para o cliente conferir, toque em **Enviar para o cliente confirmar**. O atendente volta para a conversa e pergunta o que faltar.",
    "Se já combinou tudo com o cliente, toque em **Registrar pedido**. Ele vai para a cozinha, e o cliente recebe o número.",
  ], wrong: "Depois de registrado, abra o pedido pelo botão com o número, no alto da conversa, para mudar ou cancelar." },
  { id: "whatsapp-store", title: "Atender quem monta o pedido na loja pelo WhatsApp", at: ["messaging", "online"], any: ["messaging.view", "online.view"], words: "montar pedido link loja online finalizar continuar itens escolhidos", steps: [
    "O cliente toca em **Montar pedido** na conversa e escolhe na loja. O link vale para um navegador, por até 2 horas.",
    "Se ele continua no WhatsApp, o atendente pergunta o que falta ou mostra o resumo sozinho.",
    "Se ele finaliza na loja, o pedido aparece em **Pedidos online**, como **iniciado no WhatsApp**. Aceite como os outros.",
    "Se você assumiu a conversa antes, os itens esperam por você: em **Corrigir pedido**, toque em **Usar estes itens**.",
  ], wrong: "O cliente recebe pelo WhatsApp se o pedido chegou, foi aceito, recusado ou venceu, e quando fica pronto ou sai. A devolução de um pagamento aparece só na página do pedido." },
  { id: "whatsapp-customer", title: "Cadastrar ou editar o cliente pela conversa", at: ["messaging"], any: ["orders.create"], words: "nome telefone endereço perfil alterar mudar dados esconder lateral", steps: [
    "Em **WhatsApp**, abra a conversa e toque no nome do cliente, no alto. Quem ainda não tem cadastro abre direto no formulário.",
    "Para mudar nome, telefone ou endereços, toque em **Editar cadastro** e depois em **Salvar cliente**.",
    "Para montar o pedido com um endereço salvo, toque nele e em **Usar no rascunho**.",
    "Em telas largas, **Ocultar perfil** e **Mostrar perfil** fecham e abrem a coluna ao lado da conversa.",
  ], wrong: "Sem cadastro, o nome é o que o cliente usa no WhatsApp e pode mudar sozinho. Depois de cadastrado, vale o nome de Clientes." },
  { id: "whatsapp-history", title: "Consultar o histórico de pedidos no WhatsApp", at: ["messaging"], any: ["messaging.view"], words: "perfil cliente endereço compras anteriores repetir", steps: [
    "Abra a conversa em **WhatsApp**. Em telas menores, toque em **Perfil e pedidos**.",
    "Confira o nome e a última entrega. Se o número for compartilhado, só aparecem pedidos desta conversa.",
    "Em **Histórico de pedidos**, toque no número para ver os itens. Abra o pedido para conferir a ficha completa.",
    "Toque em **Repetir no rascunho** num pedido concluído, na lista ou na ficha. O endereço vem junto, se a conversa não tiver outro. Escolha o pagamento e confira os preços de hoje.",
  ], wrong: "Repetir substitui os itens do rascunho só ao salvar ou enviar. Feche a edição para sair sem substituí-los." },
  { id: "whatsapp-discard", title: "Descartar um rascunho do WhatsApp", at: ["messaging"], any: ["messaging.reply"], words: "limpar excluir apagar remover pedido inteiro desistiu cancelar desfazer", steps: [
    "Em **WhatsApp**, abra a conversa e toque em **Corrigir pedido**.",
    "Para tirar só um item, diminua a quantidade. Para limpar o pedido inteiro, toque em **Descartar rascunho**.",
    "Confira e toque em **Sim, descartar**. A conversa e os pedidos registrados ficam no histórico.",
    "Se foi por engano, toque em **Desfazer** antes de a conversa mudar. Confira o pedido de novo, pois o resumo antigo perdeu a validade.",
  ], wrong: "Com pagamento em andamento, não é possível descartar. Para cancelar um pedido registrado, abra o pedido pelo número." },
  { id: "whatsapp-find", title: "Encontrar uma conversa no WhatsApp", at: ["messaging"], any: ["messaging.view"], words: "buscar procurar pesquisar antiga nome telefone número pedido filtro minhas", steps: [
    "Em **WhatsApp**, escreva o nome, o telefone ou o número do pedido em **Buscar conversa**. A busca olha todas as conversas, também as antigas.",
    "Para ver só o pedido, e não telefones parecidos, escreva com #, como #1057.",
    "Toque na conversa. Ao voltar, a busca continua como estava. **Limpar** mostra a lista de novo.",
    "Sem buscar, **Minhas conversas** mostra as que estão com você, e **Todas** mostra as mais recentes. **Próxima página** leva às mais antigas.",
  ], wrong: "Um número de mais de uma pessoa não aparece pelo nome do cadastro. Busque pelo telefone ou pelo nome do WhatsApp." },
  { id: "whatsapp-approve", title: "Aprovar respostas do atendente virtual", at: ["messaging"], any: ["messaging.reply"], words: "revisar robô ia descartar editar mudar corrigir texto", steps: [
    "Em **WhatsApp**, toque em **Aguardando aprovação** e abra a conversa.",
    "Leia o que o cliente escreveu e compare com o rascunho. **Mudou** mostra o que a última mensagem trocou, e **Falta** o que ainda vai ser perguntado.",
    "Se aparecer **Confira** ou **Duas leituras**, leia a conversa inteira antes de aprovar. Com **Responde sozinho**, só chega aqui o resumo que ninguém conseguiu conferir.",
    "Se estiver certo, toque em **Enviar resposta**. Ela vence em 15 minutos.",
    "Para acertar o texto, toque em **Mudar resposta**, escreva e toque em **Enviar resposta**. Os botões do cliente continuam os mesmos.",
    "Se estiver errado, toque em **Descartar e assumir** e responda você.",
  ], wrong: "O resumo do pedido e os preços não mudam pelo texto. Para isso, toque em **Corrigir pedido**. Se o cliente escrever depois da resposta, ela não pode mais ser aprovada: espere a nova." },
  { id: "whatsapp-uncertain", title: "Resolver um envio sem confirmação no WhatsApp", at: ["messaging"], any: ["messaging.recover"], words: "não entregue falhou repetir duplicada", steps: [
    "Em **WhatsApp**, toque em **Envios para conferir** e abra a conversa.",
    "Procure a mensagem na mesma conversa, no celular do restaurante.",
    "Se ela estiver lá, toque em **Chegou no celular**.",
    "Se não estiver, toque em **Enviar de novo** e confirme.",
  ], wrong: "Se estiver em dúvida, responda pelo celular. Enviar de novo sem conferir pode mandar a mesma mensagem duas vezes." },
  { id: "whatsapp-stop", title: "Parar o atendente virtual do WhatsApp", at: ["messaging"], any: ["messaging.reply", "messaging.automate"], words: "emergência desligar pausar robô errado", steps: [
    "Em **WhatsApp**, toque em **Parar atendente** e depois em **Parar agora**. Nada mais sai do Primos.",
    "Responda pelo celular do restaurante. As conversas em andamento ficam em **Precisam da equipe**.",
    "Quando estiver resolvido, toque em **Retomar atendente**.",
    "Devolva cada conversa com **Voltar ao atendente virtual**. As que você não devolver ficam com a equipe.",
  ] },
  { id: "whatsapp-performance", title: "Ver o desempenho do atendente do WhatsApp", at: ["messaging"], any: ["messaging.automate"], words: "relatório números erros custo ia tempo resposta correção revisar", steps: [
    "Em **WhatsApp**, toque em **Desempenho** e escolha o período.",
    "**Feitos sem a equipe** mostra os pedidos que o atendente fechou sozinho, e **Por que passou à equipe** os motivos. **Como cada número é contado** explica cada um.",
    "Em **Correções da equipe**, leia **Mensagem que levou a isso** e **O que mudou**. **Cliente escreveu antes** aparece quando não dá para saber qual mensagem foi. Na dúvida, toque em **Abrir conversa**.",
    "Escolha **Erro do atendente**, **Cliente mudou** ou **Outro motivo** e toque em **Salvar revisão**. Só o primeiro conta como erro, e entra em **O que melhorar primeiro**, do mais frequente ao menos.",
    "Se foi erro, toque em **Usar a conversa**. Leia cada linha de **Exemplo para os testes (opcional)** e tire o que sobrou de nome, telefone ou endereço. Entre colchetes fica o botão que o cliente tocou.",
    "Toque em **Baixar exemplos** e mande o arquivo para quem cuida do Primos.",
  ], wrong: "Os números de cada dia ficam guardados quando as conversas são apagadas, mas não dá para abrir uma conversa que já saiu." },
  { id: "whatsapp-mistake", title: "Apontar um erro do atendente do WhatsApp", at: ["messaging"], any: ["messaging.automate"], words: "pergunta à toa chamou equipe endereço errado reclamar robô falha", steps: [
    "Em **WhatsApp**, abra a conversa e toque em **Mais opções**.",
    "Toque em **Apontar erro do atendente** e escolha o tipo.",
    "Se quiser, escreva o que o cliente disse, sem nome, telefone ou endereço.",
    "Toque em **Anotar erro**. Ele entra em **Desempenho → O que melhorar primeiro**.",
  ], wrong: "Se você corrigiu o pedido, não precisa apontar: a correção já aparece em Desempenho para revisar." },
  { id: "whatsapp-texts", title: "Mudar o que o atendente do WhatsApp escreve", at: ["messaging"], any: ["messaging.automate"], words: "mensagem texto frase saudação nome robô editar personalizar aviso", steps: [
    "Em **WhatsApp**, toque em **Mensagens** e escolha o momento da conversa.",
    "Em **Podem ser mudadas**, toque em **Mudar texto**. As de **Texto fixo** são só para leitura.",
    "Escreva a mensagem e confira em **O cliente recebe**. Mantenha as partes entre chaves, como {numero}: o Primos preenche.",
    "Toque em **Salvar**. Vale a partir da próxima mensagem.",
    "Para o atendente se apresentar pelo nome, toque em **Mudar** ao lado de **Nome do atendente** ou **Nome do restaurante**.",
  ], wrong: "Toque em **Mudar texto**, depois em **Usar o original** e em **Salvar**. Os textos antigos ficam em **Mudanças anteriores**." },
  { id: "whatsapp-answers", title: "Criar respostas prontas para perguntas comuns no WhatsApp", at: ["messaging"], any: ["messaging.automate"], words: "estacionamento reserva wifi pergunta frequente dúvida faq robô automática", steps: [
    "Em **WhatsApp**, toque em **Mensagens → Respostas prontas** e depois em **Nova resposta**.",
    "Escreva o **Assunto**. Em **Palavras do cliente**, ponha uma por linha: estacionamento, vaga, parar o carro.",
    "Escreva a **Resposta**, sem preços e sem terminar com uma pergunta. Toque em **Salvar**.",
    "Em **Testar pergunta**, escreva como o cliente escreveria e toque em **Testar**. Nada é enviado.",
    "Se ela não for reconhecida, toque em **Mudar** e acrescente as palavras que faltaram.",
  ], wrong: "Toque em **Desligar** na resposta. Ela para de ser enviada e pode ser ligada de novo." },
  { id: "whatsapp-notices", title: "Avisar pelo WhatsApp que o pedido está pronto ou saiu", at: ["messaging", "orders", "delivery"], any: ["messaging.view"], words: "notificação aviso cliente retirada entrega saiu pronto", steps: [
    "Vale só para pedidos feitos pelo atendente do **WhatsApp**. O aviso sai sozinho, uma vez.",
    "Na retirada, ele sai quando o pedido fica pronto: pelas estações da **Cozinha** ou por **Pronto**.",
    "Na entrega, ele sai quando você registra a saída do entregador em **Entregas**.",
    "Tocou por engano? Desfaça a saída em 20 segundos, e o cliente não recebe nada.",
  ], wrong: "Sem o toque da equipe, nenhum aviso sai. Se o envio falhar, a conversa aparece em **Precisam da equipe**." },
  { id: "whatsapp-paid", title: "Entender o pagamento pelo WhatsApp", at: ["messaging"], any: ["messaging.view"], words: "pix cartão mercado pago comprovante pago devolução código link", steps: [
    "O cliente escolhe **Pix agora** ou **Cartão agora** na conversa e recebe o código ou o link do Mercado Pago.",
    "Enquanto ele não paga, a conversa mostra **Esperando o pagamento de** e o valor. O pedido ainda não existe.",
    "Quando o Mercado Pago confirma, o pedido entra sozinho na cozinha, já pago. Não cobre de novo.",
    "Comprovante não vale como pagamento. Se o cliente mandar um, espere a confirmação.",
    "Se você assumir ou responder antes, o Primos pergunta. Em **Interromper e assumir**, o código deixa de valer. Se já estava pago, o pedido segue.",
  ], wrong: "Se faltou um item ou o pagamento chegou tarde, o valor volta sozinho. O que precisar de alguém aparece em **Pagamentos para devolver**, em **Pedidos online**." },
  { id: "whatsapp-mute", title: "Impedir o atendente de responder um contato", at: ["messaging"], any: ["messaging.reply"], words: "fornecedor família amigo pessoal bloquear silenciar nunca atender ignorar", steps: [
    "Em **WhatsApp**, toque em **Todas** e abra a conversa.",
    "Toque em **Mais opções** e em **Nunca atender este contato**.",
    "Confirme em **Nunca atender**. As próximas mensagens ficam só no celular.",
    "Para desfazer, abra a conversa e toque em **Voltar a atender**.",
  ], wrong: "O contato só aparece depois da primeira mensagem. Se ele ainda não escreveu, mande uma mensagem para ele pelo celular do restaurante." },
  { id: "whatsapp-erase", title: "Apagar uma conversa do WhatsApp", at: ["messaging"], any: ["customers.consent"], words: "lgpd excluir dados privacidade mensagens", steps: [
    "Em **WhatsApp**, abra a conversa e toque em **Mais opções**.",
    "Toque em **Apagar conversa**. Os pedidos do cliente ficam.",
    "Confirme em **Apagar para sempre**. Não dá para desfazer.",
  ], wrong: "No celular do restaurante e na Action Connect a conversa continua. Apague lá também, se o cliente pediu." },
  { id: "online-order", title: "Aceitar pedidos da loja online", at: ["online"], any: ["online.accept", "online.reject"], words: "recusar site", steps: [
    "Os pedidos novos ficam em **Esperam resposta**.",
    "Confira os itens, o endereço e o pagamento.",
    "Toque em **Aceitar pedido**. Só então ele vai para a cozinha.",
    "Se aparecer **Já pago**, o cliente pagou pela internet: não cobre de novo.",
    "Para não aceitar, toque em **Recusar** e escreva o motivo. O cliente vai ler.",
  ], wrong: "Responda antes do prazo: um pedido sem resposta vence sozinho. Se ele já estava pago, recusar ou deixar vencer devolve o valor ao cliente." },
  { id: "online-find", title: "Ver um pedido da loja online", at: ["online"], any: ["orders.view"], words: "abrir antigo concluído recusado vencido histórico", steps: [
    "Os pedidos em andamento ficam em **Aceitos**. Toque em **Abrir pedido** para ver tudo e receber, corrigir ou imprimir.",
    "Para um já concluído ou de outro dia, toque em **Histórico**. Ele guarda os últimos 30 dias.",
    "Escolha **Aceitos** ou **Recusados e vencidos** e toque no código do pedido.",
    "Para voltar, toque em **Voltar aos pedidos**.",
  ] },
  { id: "online-return", title: "Devolver um pagamento da loja online", at: ["online"], any: ["orders.refund"], words: "reembolso pix cartão mercado pago pago duas vezes contestação", steps: [
    "Em Pedidos online, veja a lista **Pagamentos para devolver**. Ela só aparece quando há algum.",
    "Leia o motivo e confira o pedido.",
    "Toque em **Devolver** e confirme. O Mercado Pago devolve o valor a quem pagou.",
    "Se já resolveu de outro jeito, toque em **Já resolvi fora do Primos**.",
  ], wrong: "**Já resolvi fora do Primos** não envia dinheiro: só tira o aviso da lista." },
  { id: "online-pause", title: "Pausar a loja online", at: ["online"], any: ["online.pause"], words: "parar fechar movimento cozinha cheia", steps: [
    "Em Pedidos online, toque em **Pausar**.",
    "Escolha o que pausar e **Por quanto tempo**. **Até a próxima abertura** para só neste expediente.",
    "Para voltar antes, toque em **Retomar**.",
  ] },
  { id: "online-today", title: "Mudar o horário da loja só hoje", at: ["online"], any: ["online.pause"], words: "abrir fechar cedo tarde feriado situação aberta fechada", steps: [
    "Em Pedidos online, veja no alto se a loja está aberta e até que horas.",
    "Toque em **Fechar mais cedo hoje**, **Fechar mais tarde hoje** ou **Abrir agora**.",
    "Escolha o horário de fechar. Para um que não está na lista, toque em **Outro**.",
    "Confira o último pedido e confirme.",
    "Para desfazer, toque em **Voltar ao horário normal**.",
  ], wrong: "A mudança vale só para hoje e termina sozinha. Pedidos já aceitos ou agendados continuam valendo." },

  // Cozinha
  { id: "prepare", title: "Preparar os pedidos", at: ["kitchen"], any: ["kitchen.advance"], words: "iniciar pronto fila comanda som", steps: [
    "Comece pelo primeiro da fila: é o de prazo mais próximo. Faixa vermelha cheia é atraso de 10 minutos ou mais.",
    "Toque em **Iniciar preparo**.",
    "Em **Última estação · Libera o pedido**, as outras estações já terminaram e a comida delas está esperando.",
    "Quando terminar, confira o número do pedido no botão e toque em **Marcar como pronto**.",
    "Na embalagem, comece por **Disponível para embalar**. Os que aguardam outras estações ficam no fim, com o nome de quem falta.",
  ], wrong: "Se a tela ficar sem conexão, a fila pausa e volta sozinha. Se não houver aviso sonoro, toque em **Tocar para ativar o som** ou **Som desligado**." },
  { id: "out-of-ingredient", title: "Avisar que um ingrediente acabou", at: ["kitchen"], any: ["ingredients.availability"], words: "falta esgotado sem", steps: [
    "Toque na faixa **Ingredientes**, acima da fila.",
    "Em **Todos**, busque o ingrediente.",
    "Toque em **Esgotado**. Os produtos que dependem dele param de ser vendidos.",
    "Quando chegar mais, volte e toque em **Disponível**.",
  ] },
  { id: "loss", title: "Registrar uma perda", at: ["kitchen"], any: ["stock.waste", "stock.manage"], words: "queimou caiu venceu desperdício lixo", steps: [
    "Toque em **Perdas**.",
    "Escolha o ingrediente.",
    "Toque na quantidade, ou digite outra, e no motivo.",
    "Toque em **Registrar perda**. Na tela fixa da cozinha, digite antes o seu usuário e PIN.",
  ], wrong: "Para corrigir uma perda errada, peça a quem cuida do estoque." },
  { id: "batch", title: "Registrar massa, molho ou outro preparo", at: ["kitchen", "stock/Produção"], any: ["stock.produce", "stock.manage"], words: "produção receita lote", steps: [
    "Toque em **Produção** e escolha o que foi feito.",
    "Toque em quantas receitas foram feitas, ou digite. Se quiser, toque nos dias de **Validade**.",
    "Corrija o rendimento para o que saiu de verdade.",
    "Toque em **Registrar produção**. Na tela fixa da cozinha, digite antes o seu usuário e PIN.",
  ], wrong: "Se faltar saldo de um ingrediente, peça para contar o estoque dele." },

  // Caixa
  { id: "open-shift", title: "Abrir o caixa", at: ["cash"], any: ["cash.operate", "cash.allShifts"], words: "começar turno troco", steps: [
    "Conte o dinheiro que está na gaveta.",
    "Digite o valor em **Fundo inicial (R$)**.",
    "Se aparecer o valor deixado no último turno, compare com o que você contou. A tela mostra se falta ou sobra.",
    "Toque em **Abrir caixa**.",
  ] },
  { id: "receive", title: "Receber um pagamento", at: ["cash", "delivery"], any: ["cash.operate", "cash.allShifts"], words: "cobrar pagar pix cartão dinheiro troco dividir conta", steps: [
    "Toque no pedido a receber.",
    "Escolha a forma de pagamento.",
    "Para mais de uma forma, toque em **Dividir pagamento** e informe o valor desta parte.",
    "Em dinheiro, toque na nota recebida ou digite o valor. Confira o troco acima do botão de registro.",
    "Em Pix ou cartão, confira se o pagamento entrou. Se a tela pedir confirmação, marque o valor conferido. Se mudar a quantia, confira de novo.",
    "Registre o pagamento. Se ainda houver saldo, repita com a próxima forma.",
  ], wrong: "Se aparecer que o pagamento não foi confirmado, não cobre de novo. Toque em **Verificar agora**." },
  { id: "machine-charge", title: "Cobrar na maquininha pelo Caixa", at: ["cash", "delivery"], any: ["cash.operate", "cash.allShifts"], words: "cartão crédito débito point mercado pago automático manual pdv standalone", steps: [
    "Toque no pedido e escolha a forma, como Crédito ou Débito.",
    "Confira o nome e o modo da maquininha. Se mudar o modo nela, aguarde alguns segundos para o Caixa atualizar.",
    "Em modo PDV, toque no botão de cobrança para enviar o valor. O Caixa registra o pagamento quando o Mercado Pago confirma.",
    "Em modo manual, digite o valor na maquininha. Após a aprovação, toque em **Já cobrei: só registrar** e registre o pagamento.",
    "Se recusar, cobre de novo ou escolha outra forma. Para desistir, toque em **Cancelar cobrança**.",
    "Se aparecer para olhar a maquininha, veja o resultado nela e toque em **Aprovado na maquininha** ou **Não foi aprovado**.",
  ], wrong: "Se o modo não for confirmado, o Caixa consulta de novo. Antes de cobrar por outro meio, confira na maquininha se o cliente já pagou." },
  { id: "settle", title: "Acertar com o entregador", at: ["cash", "delivery/Para acerto", "delivery/Entregadores"], any: ["cash.operate", "cash.allShifts"], words: "motoboy entregador prestação contas dinheiro troco", steps: [
    "No Caixa, toque no entregador em **Acertos pendentes**. Em Entregas, use **Para acerto**.",
    "Confira as entregas da lista.",
    "Conte o dinheiro com o entregador, com o troco que ele levou.",
    "Confira também os comprovantes de Pix e cartão.",
    "Toque em **Acertar todas**. Para acertar uma só, toque nela e depois em **Confirmar acerto**.",
  ], wrong: "Se o cliente pagou de outro jeito, mude a forma antes de confirmar." },
  { id: "cash-movement", title: "Registrar sangria ou suprimento", at: ["cash"], any: ["cash.correct"], words: "retirar colocar dinheiro gaveta", steps: [
    "Com o caixa aberto, toque em **Sangria ou suprimento**.",
    "Escolha **Sangria** para retirar ou **Suprimento** para colocar dinheiro.",
    "Digite o valor e toque em um motivo, ou escreva outro.",
    "Confirme.",
  ] },
  { id: "wrong-method", title: "Corrigir a forma de pagamento", at: ["cash"], any: ["cash.correct"], words: "errado estornar pix cartão trocar", steps: [
    "No turno aberto, toque no recebimento.",
    "Toque em **Corrigir forma de pagamento**.",
    "Escolha a forma certa e toque em um motivo, ou escreva outro.",
    "Toque em **Confirmar correção**.",
  ], wrong: "Se o pagamento não existiu, use **Estornar recebimento**. Turnos fechados não podem ser corrigidos." },
  { id: "close-shift", title: "Fechar o caixa", at: ["cash"], any: ["cash.operate", "cash.allShifts"], words: "encerrar turno contar gaveta diferença", steps: [
    "Resolva antes os **Acertos pendentes**, se puder. Depois toque em **Fechar caixa**.",
    "Conte só o dinheiro da gaveta, sem Pix nem cartão.",
    "Digite em **Dinheiro contado (R$)** e toque em **Conferir valor**.",
    "Se estiver certo, toque em **Confirmar fechamento**. A diferença aparece depois. Sem outro caixa aberto, o atendente do **WhatsApp** passa a responder que o restaurante está fechado.",
    "Se houver diferença, toque no motivo. Em **Fica na gaveta (R$)**, digite o que fica para o próximo turno.",
    "Toque em **Salvar**. Com **Agora não**, dá para voltar depois em **Completar fechamento**.",
  ], wrong: "O fechamento não pode ser desfeito. Errou ao digitar? Toque em **Corrigir valor** antes de confirmar. Se entrar um recebimento durante a contagem, confira o valor de novo. Pedidos a receber ficam para o próximo turno." },

  // Entregas
  { id: "dispatch", title: "Mandar um pedido com o entregador", at: ["delivery"], any: ["delivery.dispatch"], words: "saída despachar atribuir motoboy entregador", steps: [
    "Em **Sem entregador**, toque no entregador. Para vários pedidos, marque a caixa de cada um.",
    "Confira os números na seleção. Toque no número para remover o pedido. Se algum estiver fora do filtro, toque em **Mostrar todos**.",
    "Em **Atribuir a**, escolha o entregador e toque em **Atribuir**. Trocar de aba limpa a seleção.",
    "Se o pedido ainda está em **Na cozinha**, toque em **Escolher entregador** ou espere ficar pronto.",
    "Em **Prontos para sair**, confira o **Troco levado (R$)** dos pedidos em dinheiro.",
    "Toque em **Registrar saída**. Com dois ou mais do mesmo entregador, use **Registrar saída de todos**.",
  ], wrong: "Tocou no entregador errado? Toque em **Desfazer**, no alto da lista. Mais tarde, use **Mais** e depois **Reatribuir** ou **Tirar entregador**. Em **Aguardam pagamento**, receba o pedido no caixa antes da saída." },
  { id: "delivery-late", title: "Ver as entregas atrasadas", at: ["delivery"], any: ["delivery.dispatch"], words: "atraso prazo tempo telefone cliente ligar", steps: [
    "Cada pedido mostra quanto falta para o prazo. Faltando 5 minutos ou menos fica amarelo, e atrasado fica vermelho.",
    "**Pronto há** mostra quanto a comida já esperou. Fica em destaque com 5 minutos sem entregador ou 10 aguardando a saída.",
    "Toque em **atrasados**, no alto da tela, para ver só os atrasados.",
    "Para ligar ao cliente, toque em **Mais** no pedido e depois no telefone.",
    "Toque em **Limpar filtros** para voltar à lista toda.",
  ] },
  { id: "delivery-result", title: "Registrar entrega, falha ou retorno", at: ["delivery"], any: ["delivery.dispatch"], words: "voltou cliente ausente entregue", steps: [
    "Depois da saída, toque em **Registrar entrega** quando o entregador confirmar.",
    "Se não deu certo, toque em **Falhou** e escolha o motivo.",
    "Quando o pedido voltar à loja, toque em **Registrar retorno**.",
    "Um pedido que voltou pode sair de novo ou ser cancelado.",
  ] },
  { id: "undo-departure", title: "Desfazer uma saída registrada por engano", at: ["delivery"], any: ["delivery.dispatch"], words: "errado voltar cancelar saiu motoboy", steps: [
    "Logo depois de registrar a saída, toque em **Desfazer**, ao lado da mensagem no alto da lista.",
    "Mais tarde, toque em **Mais** no pedido em **Em rota** e depois em **Desfazer saída**.",
    "O pedido volta para **Prontos para sair**, com o mesmo entregador.",
    "Confira o **Troco levado (R$)** antes de registrar a saída de novo.",
  ], wrong: "Se o entregador já saiu com o pedido, não desfaça. Use **Falhou** e depois **Registrar retorno**." },
  { id: "courier-setup", title: "Cadastrar um entregador", at: ["delivery/Entregadores", "manager/Equipe"], any: ["delivery.couriers"], words: "motoboy entregador novo login celular", steps: [
    "Se ele vai usar o celular, crie a conta em **Gestão → Equipe**, com uma função de entregador. O cadastro é feito junto.",
    "Sem celular, abra **Entregas**, depois **Entregadores**.",
    "Digite o nome e toque em **Cadastrar entregador**.",
    "Use **Marcar indisponível** quando ele não estiver trabalhando.",
  ] },
  { id: "courier-deliver", title: "Fazer uma entrega", at: ["courier"], words: "rota mapa cobrar", steps: [
    "Confira o endereço e quanto cobrar.",
    "Toque em **Abrir rota no mapa** para ver o caminho.",
    "Ao entregar, toque em **Registrar entrega**. Em dinheiro, toque na nota recebida ou digite o valor.",
    "Toque em **Confirmar entrega**.",
    "Se não conseguir entregar, toque em **Tentativa falhou**, escolha o motivo e volte à loja.",
    "De volta com o pedido, toque em **Registrar retorno**.",
  ] },
  { id: "courier-route", title: "Planejar a rota de entregas", at: ["courier"], words: "mapa GPS voltar restaurante google", steps: [
    "A rota começa no ponto salvo pela gerência. Se faltar, antes de sair toque em **Marcar restaurante aqui** e permita a localização. Esse ponto temporário só vale nesta tela.",
    "Ative **Voltar ao restaurante** para incluir a volta no cálculo.",
    "Confira a sequência e os prazos. O cálculo usa linha reta e prioriza pedidos já atrasados. Sem ponto, use **Abrir rota no mapa** em cada pedido.",
    "Toque em **Abrir rota no Google Maps**. Se houver vários trechos, abra um de cada vez e confira as paradas no mapa.",
    "Depois de registrar uma entrega, use **Recalcular daqui** para planejar as restantes a partir do celular.",
  ] },
  { id: "courier-offline", title: "Trabalhar sem sinal", at: ["courier"], words: "internet conexão offline conflito", steps: [
    "Registre a entrega normalmente, mesmo sem sinal.",
    "Ela fica em **Registros neste telefone** como **Aguardando envio**.",
    "Quando o sinal voltar, ela é enviada sozinha. Se demorar, toque em **Tentar enviar agora**.",
    "**Confirmado** quer dizer que o restaurante recebeu.",
  ], wrong: "Em **Conflito**, avise o restaurante e depois toque em **Já avisei**. Não limpe os dados do navegador antes do envio." },

  // Cardápio
  { id: "change-price", title: "Mudar o preço de um produto", at: ["menu/Produtos"], words: "valor aumentar reajuste", steps: [
    "Busque o produto e toque em **Editar**.",
    "Mude o **Preço base (R$)**. Preços diferentes por canal ficam em **Preços por canal**.",
    "Confira a prévia do preço.",
    "Toque em **Publicar alterações**.",
  ], wrong: "Para vários produtos de uma vez, use **Selecionar** e depois **Alterar**." },
  { id: "sold-out", title: "Tirar um produto de venda", at: ["menu/Produtos"], words: "esgotado acabou arquivar pausar excluir remover apagar restaurar", steps: [
    "Busque o produto na lista.",
    "Se for só por um tempo, toque em **Esgotado**.",
    "Quando voltar, toque em **Disponível**.",
    "Para tirar de vez, toque em **Editar**, marque **Arquivar produto** e toque em **Publicar alterações**.",
    "Para trazer de volta, toque em **Arquivados** e, no produto, em **Disponível**.",
  ] },
  { id: "packaging", title: "Controlar caixas de pizza e outras embalagens", at: ["menu/Produtos", "stock/Saldos"], words: "embalagem caixa pote viagem retirada entrega", steps: [
    "Em **Produtos**, busque o produto e toque em **Editar**.",
    "Abra **Embalagem para levar e entrega** e toque em **+ Embalagem**.",
    "Escreva o nome, como Caixa de pizza 45 cm, e quantas cada unidade usa.",
    "Toque em **Publicar alterações**.",
    "Em **Estoque**, cadastre a embalagem com a quantidade, o mínimo e o custo.",
  ], wrong: "Se a caixa já estava na receita, tire de lá. Quando a embalagem acaba, o produto só pode ser vendido para comer aqui." },

  // Estoque
  { id: "stock-count", title: "Contar o estoque", at: ["stock/Contagem", "stock/Saldos"], words: "inventário conferir saldo", steps: [
    "Em **Contagem**, toque em **Começar contagem**.",
    "Digite as quantidades, com o que já está reservado. Cada uma é salva ao sair do campo.",
    "Use **Falta contar** para ver o que resta. Outros celulares podem ajudar.",
    "Toque em **Conferir diferenças**.",
    "Se estiver certo, toque em **Aplicar contagem**. Só então os saldos mudam.",
  ], wrong: "Achou um valor estranho? Toque em **Voltar a contar**. O que ninguém contou fica como está." },
  { id: "stock-receive", title: "Receber mercadoria", at: ["stock/Compras", "finance/orders"], any: ["stock.manage", "finance.purchases"], words: "compra chegou fornecedor nota entrada", steps: [
    "Em **Compras**, ache a compra. Se ela não existir, crie em **Nova compra**.",
    "No Estoque, toque em **Receber compra**. No Financeiro, em **Receber mercadoria**.",
    "Digite o que chegou de verdade, mesmo que seja só uma parte. No Financeiro, use **Chegou tudo**, **Não chegou** ou **Recusar tudo**.",
    "Toque em **Confirmar recebimento**. O saldo aumenta na hora.",
  ] },
  { id: "stock-adjust", title: "Dar baixa ou corrigir um saldo", at: ["stock/Saldos"], words: "perda desperdício ajuste vencido movimentar", steps: [
    "Ache o ingrediente em **Saldos**.",
    "Para perda ou ajuste, toque em **Movimentar** e escolha a operação.",
    "Para corrigir pelo que está na prateleira, toque em **Contar**.",
    "Digite a quantidade e salve.",
  ], wrong: "Digitou em kg o que era g? Confira **Digitar em** antes de salvar." },

  // Financeiro, Clientes, Promoções
  { id: "expense", title: "Registrar uma despesa", at: ["finance/overview", "finance/pay"], any: ["finance.record"], words: "conta boleto pagar aluguel luz", steps: [
    "Toque em **Nova despesa**.",
    "Informe a descrição e o valor.",
    "Se aparecer **Pagamento**, escolha **Já paguei** ou **Pagar depois**.",
    "Escolha a conta e o dia. Para parcelar, toque no número de parcelas. Depois toque em **Registrar**.",
    "No dia de pagar, abra a conta em **A pagar** e toque em **Pagar**.",
  ], wrong: "Para uma conta que se repete, escolha em **Repete** de quanto em quanto tempo." },
  { id: "new-customer", title: "Cadastrar um cliente", at: ["customers/people"], any: ["customers.edit"], words: "telefone endereço", steps: [
    "Busque antes pelo telefone, para não repetir o cadastro.",
    "Toque em **Novo cliente**.",
    "Informe o nome e o **Telefone com DDD**.",
    "Toque em **Cadastrar**. O endereço é incluído depois, em **Endereços**.",
  ] },
  { id: "new-promotion", title: "Criar uma promoção", at: ["promotions"], any: ["promotions.edit"], words: "desconto oferta cupom", steps: [
    "Toque em **Nova promoção** e escolha um modelo.",
    "Diga o que o cliente recebe, quando vale e os limites.",
    "Toque em **Conferir** e veja a margem de cada produto.",
    "Toque em **Publicar agora** para colocar no ar ou em **Salvar rascunho** para continuar depois.",
  ], wrong: "Para tirar do ar na hora, toque em **Pausar** na promoção. Sem **Publicar agora**, peça a quem publica promoções." },

  // Gestão
  { id: "store-publish", title: "Mudar algo na loja online", at: ["manager/Loja online", "manager/store/status", "manager/store/identity", "manager/store/content", "manager/store/products", "manager/store/hours", "manager/store/delivery", "manager/store/sales"],
    words: "publicar horário foto banner site", steps: [
      "Abra a parte que vai mudar, como **Horários** ou **Produtos**.",
      "Mude e toque em **Salvar no rascunho**. O cliente ainda não vê.",
      "Em **Situação**, toque em **Ver prévia** para conferir.",
      "Toque em **Publicar**.",
    ], wrong: "Se saiu errado, em **Situação** use **Voltar a esta** na versão anterior." },
  { id: "add-staff", title: "Criar a conta de um funcionário", at: ["manager/Equipe"], words: "login usuário novo contratar", steps: [
    "Abra **Gestão → Equipe** e toque em **Adicionar funcionário**.",
    "Informe o usuário e escolha a função. Ela define o que a pessoa pode fazer.",
    "Toque em **Gerar senha aleatória** ou digite uma.",
    "Confirme e entregue a senha em particular. Ela só aparece uma vez.",
  ] },
  { id: "reset-password", title: "Alguém esqueceu a senha ou saiu da equipe", at: ["manager/Equipe"], words: "redefinir bloquear desativar pin demitir", steps: [
    "Abra **Gestão → Equipe** e ache a pessoa.",
    "Esqueceu a senha: toque em **Redefinir senha** e entregue a nova em particular.",
    "Esqueceu ou bloqueou o PIN: toque em **Limpar PIN**. A pessoa cria outro.",
    "Saiu da equipe: toque em **Desativar**. O histórico é mantido.",
  ] },
  { id: "dedicate", title: "Configurar uma tela fixa", at: ["manager/Dispositivos"], words: "kds totem tablet cozinha terminal dedicada", steps: [
    "Entre com a sua conta no aparelho que vai ficar fixo.",
    "Em **Gestão → Dispositivos**, toque em **Configurar tela dedicada**.",
    "Dê um nome e escolha a função. Na cozinha, escolha também as estações.",
    "Toque em ativar. O aparelho passa a abrir só essa tela.",
  ], wrong: "Para mudar a função, use outro aparelho: em **Gestão → Dispositivos**, toque em **Revogar tela** e configure de novo." },
  { id: "printer-setup", title: "Separar as impressoras do caixa, da entrega e da cozinha", at: ["manager/Impressoras"], any: ["printers.manage"], words: "configurar balcão tipo de pedido comanda junta via estação", steps: [
    "Em **Gestão → Impressoras**, cadastre as três impressoras e toque em **Testar** em cada uma.",
    "Toque em **Configuração pronta** e escolha a impressora do caixa, da entrega e da cozinha.",
    "Toque em **Aplicar configuração**. As três trocam as regras que tinham.",
    "Para mudar uma delas depois, toque em **Configurar** e escolha **Tipos de pedido** ou **Comandas da cozinha**.",
    "Faça um pedido de teste de cada tipo e confira o papel.",
  ], wrong: "Se sair via repetida, outra impressora ativa tem as mesmas vias marcadas. Toque em **Configurar** nela e desmarque em **Quando imprimir**." },
  { id: "printer", title: "A impressora não imprime", at: ["manager/Impressoras", "manager/Diagnóstico"], any: ["printers.manage"], words: "papel cupom via comanda falha", steps: [
    "Confira se ela está ligada, com papel e na rede.",
    "Abra **Gestão → Impressoras** e toque em **Testar**.",
    "Se o teste sair, ache a via em **Fila de impressão**.",
    "Toque em **Tentar novamente** ou em **Redirecionar** para outra impressora. Depois toque em um motivo.",
  ], wrong: "Se a via pedir conferência, veja antes se o papel saiu. Se não saiu, toque em **Imprimir 2ª via**. Uma via parada por mais de 30 minutos não sai sozinha: ache-a na fila e escolha." },
  { id: "printer-paper", title: "Acompanhar a bobina pela rede", at: ["manager/Impressoras"], any: ["printers.manage"], words: "sensor papel ip rede esc pos", steps: [
    "Confira no manual se a impressora aceita DLE EOT 4. No servidor, abra **Gestão → Impressoras**.",
    "Toque em **Configurar**, escolha **Rede por IP** e confira o endereço.",
    "Toque em **Consultar ESC/POS** e em **Testar conexão**. Confira se a leitura bate com a bobina.",
    "Toque em **Salvar impressora** e em **Testar**. Confira a via no papel.",
  ], wrong: "Sem papel ou sem resposta válida, o envio para essa impressora fica bloqueado. Se o modelo não aceitar a consulta, escolha **Sem consulta**." },
  { id: "printer-agent", title: "Instalar ou atualizar o agente de impressão", at: ["manager/Impressoras"], any: ["printers.manage"], words: "outro pc computador windows usb desatualizado antes login", steps: [
    "Em **Gestão → Impressoras**, toque em **Conectar computador** ou em **Reinstalar** no computador da lista.",
    "Confira o nome e o endereço do servidor. Para imprimir antes do login, escolha **Ao ligar o PC**.",
    "Toque em **Baixar instalador**. Leve o arquivo ao computador da impressora e execute como administrador.",
    "Confira se o computador aparece conectado e se a impressora está na lista.",
    "No servidor, confira o destino **Outro PC** e toque em **Testar**. Confira a via no papel.",
  ], wrong: "Se a impressora só funciona na sua conta, escolha **Ao entrar no Windows** e abra o instalador nessa conta, sem elevar os privilégios." },
  { id: "rehearsal", title: "Testar a recuperação dos dados", at: ["manager/Dados"], any: ["data.manage"], words: "ensaio backup cópia verificação desastre restauração", steps: [
    "No computador do servidor, abra **Gestão → Dados**.",
    "Em Cópias de segurança, toque em **Salvar e testar cópia**. O ensaio usa uma base separada.",
    "Confira o resultado em Proteção dos dados. Se falhar, guarde as cópias anteriores e avise o responsável.",
    "Em Cópia fora deste computador, toque em **Testar cópia externa** e digite a senha que está guardada.",
    "Uma vez por ano, faça também o teste em outro computador, sem ligar à rede do restaurante.",
  ], wrong: "Nunca toque em **Restaurar** no servidor para fazer um teste." },
  { id: "backup-hours", title: "Programar cópias durante o atendimento", at: ["manager/Dados"], any: ["data.manage"], words: "backup hora frequência horário madrugada automática turno", steps: [
    "Abra Gestão → Dados no computador do servidor. Em Cópias de segurança, procure **Cópias a cada hora**.",
    "Para cobrir o dia inteiro, toque em **24 horas**. Para cobrir um turno, toque em **Escolher horário** e preencha Início e Fim no horário de São Paulo. O fim pode ser no dia seguinte.",
    "Se mudou a programação, toque em **Salvar horário**. A cópia diária continua em qualquer opção.",
    "Configure **Cópia fora deste computador** e confira o envio em Proteção dos dados.",
  ], wrong: "Na demonstração, o Primos salva o horário, mas só faz cópias manuais." },
  { id: "restore-file", title: "Recuperar o restaurante em outro computador", at: ["manager/Dados"], any: ["data.manage"], words: "backup desastre servidor substituir restaurar", steps: [
    "Mantenha o servidor antigo desligado. Deixe o novo sem rede e sem impressoras. Abra Gestão → Dados.",
    "Toque em **Importar cópia**, escolha o arquivo .primos mais recente e digite a senha guardada.",
    "Confira a data, os pedidos e as contas. Confirme que só um servidor vai receber pedidos e toque em **Substituir os dados**.",
    "Entre com uma conta da cópia. Confira o último pedido e o caixa antes de reconectar as telas. Programe de novo as cópias externas.",
  ], wrong: "Para testar uma cópia sem trocar os dados do restaurante, use **Testar cópia externa**." },
  { id: "backup", title: "Salvar uma cópia dos dados", at: ["manager/Dados"], words: "backup segurança restaurar pendrive", steps: [
    "No computador do servidor, abra **Gestão → Dados**.",
    "Toque em **Salvar cópia agora**.",
    "Toque em **Baixar** para guardar a cópia em outro lugar.",
    "Para enviar cópias a um pendrive ou pasta de rede, configure **Cópia fora deste computador**. Anote o destino em lugar seguro. Para alterá-lo, digite o caminho completo de novo.",
  ], wrong: "**Restaurar** troca os dados atuais pelos da cópia. Só use se tiver certeza. Se a cópia externa falhar, Proteção dos dados diz o motivo e o que fazer." },

  // Conta
  { id: "switch-screen", title: "Trocar de tela", at: ["account"], any: ["orders.view"], words: "barra menu navegação atalhos mais telas avisos notificações contadores", steps: [
    "No alto, toque na tela que quer abrir. Se ela não estiver na barra, toque em **Mais**.",
    "Procure a tela pelo assunto e toque no nome dela. Para fechar a lista sem mudar de tela, toque em **Mais** de novo.",
    "O número em **Pedidos online** mostra quantos pedidos aguardam resposta. No **WhatsApp**, ele conta as conversas em **Precisam da equipe**.",
    "O número em **Mais** soma só os avisos dos canais que ficam ali. Toque em **Mais** para ver o número de cada canal.",
    "Para ver todas as telas da sua função de uma vez, toque no seu nome e em **Trocar tela**.",
  ], wrong: "Numa tela fixa, use os botões da barra. As outras telas ficam disponíveis num aparelho de uso geral." },
  { id: "password", title: "Trocar a sua senha", at: ["account"], words: "alterar login", steps: [
    "Toque no seu nome, no alto da tela, e depois em **Senha**.",
    "Digite a senha atual e a nova duas vezes.",
    "Toque em **Salvar senha**. Suas outras telas serão desconectadas.",
  ], wrong: "Se esqueceu a senha atual, peça uma nova a quem gerencia a equipe." },
  { id: "pin", title: "Criar o seu PIN", at: ["account"], any: ["orders.cancel", "orders.refund", "orders.courtesy", "stock.produce", "stock.waste"], words: "aprovação aprovar produção perda", steps: [
    "Toque no seu nome, no alto da tela, e depois em **PIN**.",
    "Digite a sua senha e um PIN de 4 a 8 números.",
    "Toque em **Salvar PIN**.",
    "Quem pode aprovar aparece pelo nome nas telas do balcão. Use o PIN para aprovar um pedido ou registrar produção e perdas na tela da cozinha.",
  ], wrong: "O botão não aparece nas telas fixas. Entre em uma tela geral." },
] as const satisfies readonly Guide[]

export type GuideId = typeof list[number]["id"] | typeof officeGuides[number]["id"]
export const guides: readonly Guide[] = [...list, ...officeGuides]

export type Place = { view: View; label: string }

/** The guides for the screens this person opens. `account` adds those of the account menu. */
export function openGuides(views: readonly Place[], access: Access, account: boolean): Guide[] {
  const places = new Set([...listFeatures(views, access).map(f => f.id), ...(account ? ["account"] : [])])
  return guides.filter(g => g.at.some(id => places.has(id)) && (!g.any || g.any.some(p => access[p])))
}

/** The guides of a place, its own first, and among those the ones that begin there. A view has those of all its tabs; a tab also has those of the whole view. */
export function guidesAt(open: readonly Guide[], place: string): Guide[] {
  const view = place.split("/")[0]
  const begins = (g: Guide) => Number(g.at[0].split("/")[0] === view)
  const own = open.filter(g => g.at.includes(place)).sort((a, b) => begins(b) - begins(a))
  return [...own, ...open.filter(g => !own.includes(g) && (place === view ? g.at.some(id => id.startsWith(view + "/")) : g.at.includes(view)))]
}

/** Guides by the screen where each begins, in the order of the menu. Those of the account menu come last. */
export function guidesByView(open: readonly Guide[], views: readonly Place[]): { label: string; guides: Guide[] }[] {
  const places = [...views, { view: "account", label: "Sua conta" }], groups = places.map(({ label }) => ({ label, guides: [] as Guide[] }))
  for (const guide of open) {
    const at = guide.at.map(id => places.findIndex(p => p.view === id.split("/")[0])).find(i => i >= 0)
    if (at !== undefined) groups[at].guides.push(guide)
  }
  return groups.filter(g => g.guides.length)
}

/** Matches in title, other names or steps, titles first. */
export function findGuides(open: readonly Guide[], query: string): Guide[] {
  const terms = searchTerms(query)
  const rank = (g: Guide) => matchesAll([g.title], terms) ? 0 : matchesAll([g.title, g.words], terms) ? 1 : 2
  return open.filter(g => matchesAll([g.title, g.words, ...g.steps, g.wrong].map(text => text?.replaceAll("**", "")), terms))
    .map(g => ({ g, at: rank(g) })).sort((a, b) => a.at - b.at || normalize(a.g.title).localeCompare(normalize(b.g.title))).map(({ g }) => g)
}
