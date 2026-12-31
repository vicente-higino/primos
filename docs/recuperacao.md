# Primos · O que fazer quando algo para

Imprima este guia e a [lista de emergência](emergencia.md). Guarde as duas fora do computador do restaurante. A senha da cópia fica em outro lugar seguro, separada do arquivo e deste papel. Quem abre o turno deve saber quem pode buscá-la.

## Primeiro, descubra qual é o caso

| O que acontece | O que é | Onde ler |
| --- | --- | --- |
| Uma parte parou, e os dados estão no servidor | Interrupção. **Não restaure nada** | [Interrupções](#interrupções) |
| Tudo funciona, e você quer saber se a cópia presta | Ensaio | [Ensaio](#ensaio-com-tudo-funcionando) |
| O computador do servidor quebrou, sumiu ou perdeu o disco | Recuperação | [Recuperação](#recuperação-em-outro-computador) |

**Cinco coisas que pioram o problema**

1. **Restaurar uma cópia por cima de dados mais novos.** Os pedidos feitos depois da cópia somem da tela. Restaurar não conserta internet, impressora nem tela.
2. **Deixar dois servidores recebendo pedidos.** Cada um fica com uma parte, e nada junta as duas.
3. **Cobrar ou devolver de novo sem conferir.** Veja antes o extrato, a máquina ou o comprovante.
4. **Imprimir de novo sem olhar o papel.** Em **Confira se saiu no papel**, a comanda pode já estar na cozinha.
5. **Ligar à internet ou à rede do restaurante um computador usado só para teste.** Ele não pode atender clientes nem cobrar.

## Interrupções

### A internet caiu

O restaurante continua pela rede local: pedidos, cozinha, dinheiro, estoque, relatórios e impressão.

1. Continue atendendo. As telas que mostram **Servidor conectado** funcionam.
2. Pix e cartão: use a máquina com o chip dela e registre o recebimento no Caixa.
3. Param até a internet voltar: loja online, WhatsApp, pagamento online, tela dos entregadores na rua e a busca de endereço no Google. O entregador pode registrar a entrega sem sinal. O registro fica em **Aguardando envio** e vai sozinho depois.
4. Se as telas perderem o endereço quando a internet cai, trabalhe no computador do servidor. Falta cadastrar o endereço no roteador, como em [Windows](windows.md).
5. Quando voltar, confira em **Gestão → Diagnóstico** se a loja e o WhatsApp voltaram.

### As telas mostram "Servidor indisponível"

1. Veja se o computador do servidor está ligado e abra o Primos pelo atalho nele.
2. **Se abrir nele**, o problema é a rede. Confira o cabo, o roteador e se a tela está no Wi-Fi do restaurante. Desligue e ligue o roteador. As telas voltam sozinhas.
3. **Se não abrir nele**, siga a próxima parte.
4. Não anote na tela parada: ela mostra dados antigos. Use papel e registre depois.

### O computador liga, mas o Primos não abre

1. Espere 5 minutos. Depois de uma queda de energia, a base confere os próprios arquivos e pode demorar.
2. Reinicie o computador uma vez e espere mais 5 minutos.
3. Abra o Primos pelo atalho. Se ele falar em espaço no disco, apague arquivos que não são do Primos e reinicie.
4. Não apague, mova nem renomeie nada em `C:\ProgramData\Primos`. São os dados do restaurante.
5. Se não abrir, atenda no papel e chame o suporte. Só pense em outro computador depois dele.

Quando voltar, **Gestão → Diagnóstico** mostra **O servidor voltou a funcionar após uma interrupção**. Confira os últimos pedidos, os pagamentos e as impressões para conferir. Uma operação que a pessoa não viu terminar pode ter sido salva: procure antes de repetir.

### O computador do servidor não liga

1. Confira tomada, filtro de linha e cabos.
2. Atenda no papel, com número, hora, itens, valor e forma de pagamento de cada pedido.
3. Não formate, não troque o disco e não deixe ninguém reinstalar o Windows. Os dados podem estar inteiros.
4. Peça a um técnico para verificar se o disco abre em outro computador. Se abrir, o disco vale mais que a cópia.
5. Se não houver conserto a tempo, siga a [recuperação](#recuperação-em-outro-computador).

### A impressora parou

1. Confira se está ligada, com papel, fechada e sem pausa no Windows.
2. Em **Pedidos** ou **Gestão → Impressoras**, veja cada via:
   - **Não imprimiu**: toque em **Imprimir de novo**.
   - **Confira se saiu no papel**: olhe a impressora e a cozinha. Se saiu, toque em **Saiu no papel**.
   - **Impressora pausada**: a comanda espera. Ative a impressora.
3. Se a impressora fica em outro computador, veja se ele está ligado e com alguém dentro do Windows.
4. Sem conserto, em **Gestão → Impressoras** escolha outra em **Impressora reserva** ou use **Redirecionar**.

### A cópia externa falhou

As cópias neste computador continuam. **Gestão → Dados → Proteção dos dados** diz o motivo:

| Aviso | Faça |
| --- | --- |
| Conecte a unidade ou confira a rede | Ligue o pendrive ou o computador da pasta e toque em **Enviar agora** |
| O Primos não pode gravar nessa pasta | Veja se o pendrive está travado e se a pasta permite gravação |
| Libere espaço na unidade | Apague arquivos que não são do Primos ou use outra unidade |
| Escolha a pasta e a senha de novo | Toque em **Alterar**. Se repetir, troque a unidade |

Enquanto ela não voltar, a quebra do computador perde tudo desde o último envio.

## Programar as cópias

Em **Gestão → Dados → Cópias a cada hora**, o padrão **24 horas** cobre o dia inteiro. Para limitar as cópias extras ao turno, toque em **Escolher horário**, indique o início e o fim no horário de São Paulo e toque em **Salvar horário**. Se abrir às 18h30 e fechar à 1h15, haverá uma cópia às 18h30, outra a cada hora e uma última à 1h15. A cópia diária continua mesmo se escolher **Só a diária**. O servidor precisa estar ligado.

Em **Cópia fora deste computador**, configure uma pasta em outro disco ou sincronizada e guarde o caminho em local seguro. Ao alterar a configuração, digite o caminho de novo. Confira o último envio em **Proteção dos dados**. Se usar uma pasta sincronizada, confira também se o arquivo chegou à nuvem.

## Ensaio, com tudo funcionando

O Primos testa uma cópia por semana sozinho. Uma vez por mês, faça os dois primeiros no servidor. Eles não param o caixa.

1. **Gestão → Dados → Salvar e testar cópia.** O Primos restaura uma cópia nova em uma base separada, compara todas as linhas e apaga a base de teste.
2. **Testar cópia externa**, com a senha guardada no papel. Confirma que o arquivo de fora abre com essa senha e volta inteiro.
3. **Uma vez por ano, em outro computador**, faça os passos 1 a 6 da recuperação, sem ligar esse computador à rede. Anote quanto tempo levou. Depois, peça para remover o Primos e as cópias dele.

Nunca toque em **Restaurar** no servidor para testar.

## Recuperação em outro computador

Só siga se o servidor não tem conserto a tempo ou o disco se perdeu.

**Você precisa de:** o arquivo `.primos` mais novo, a senha da cópia, o instalador do Primos da mesma versão ou mais nova, e o login e a senha de um gerente do restaurante.

1. Desligue o servidor antigo e tire o cabo de rede dele. Ele não pode voltar a receber pedidos.
2. No computador novo, sem internet e sem impressoras, instale o Primos.
3. Copie o arquivo `.primos` do pendrive para esse computador. Guarde o original sem mexer.
4. Abra o Primos e crie um gerente provisório. Ele some depois.
5. Em **Gestão → Dados → Importar cópia**, escolha o arquivo e digite a senha.
   - **Senha incorreta ou arquivo danificado**: confira maiúsculas e tente a cópia anterior. Arquivos antigos usam a senha da época.
   - **Esta cópia é de uma versão mais nova**: instale uma versão mais nova do Primos.
6. Confira a data, o número de pedidos e as contas. Marque **Confirmei que só um servidor vai receber pedidos** e toque em **Substituir os dados**. O Primos não detecta se o outro computador está ligado. Se a energia cair no meio, abra o Primos de novo e confira se voltou aos dados anteriores antes de repetir.
7. Entre com o gerente do restaurante, não com o provisório.

### Conferir o que voltou

- O último pedido. Anote o número e a hora: tudo depois disso falta.
- O caixa aberto e o dinheiro esperado.
- Um produto do cardápio com seu preço, um cliente e o saldo de um ingrediente.
- Fechamentos dos últimos dias.

### Registrar o que falta desde a cópia

1. Junte comandas de papel, comprovantes, extrato do Pix, relatório das máquinas e mensagens.
2. Registre de novo os pedidos que faltam, com **reposição** e o número antigo em Observação. Eles recebem números novos.
3. **Não cobre de novo.** Registre o recebimento que já aconteceu.
4. Pagamentos online: abra o Mercado Pago e compare um por um. O Primos deixa para uma pessoa decidir as devoluções que estavam a caminho. Confira lá antes de enviar.
5. Conte o dinheiro e os ingredientes principais e corrija as diferenças com o motivo.

### Ligar o restaurante de novo, nesta ordem

1. **Rede.** Ligue o computador à rede do restaurante, com o servidor antigo ainda desligado. Em **Gestão → Integrações**, digite de novo o endereço das telas e o token da Cloudflare.
2. **Caixas.** Em cada um, abra o endereço e entre com o login.
3. **Telas da cozinha.** Em cada uma, entre como gerente e escolha as estações de novo. Toque no botão de som.
4. **Impressoras.** Refaça o destino das que estão no servidor. Em cada outro computador com impressora, baixe e execute o instalador do agente em **Gestão → Impressoras**.
5. **Teste** um pedido do caixa à cozinha e ao papel. Cancele-o depois.
6. **Cópias.** Confira o horário neste computador. Escolha a pasta externa e a senha, toque em **Salvar e testar cópia** e depois em **Testar cópia externa**.
7. **Atenda.** Só depois volte com a internet, uma coisa por vez. A loja volta fechada e o WhatsApp volta parado, de propósito. A chave do Mercado Pago volta com a cópia: confira as devoluções pendentes antes de abrir a loja.
8. Peça a um técnico para apagar o servidor antigo ou guardá-lo desligado. Nunca o ligue na rede com o Primos.

Não escreva senhas nem dados de clientes nas anotações da recuperação.
