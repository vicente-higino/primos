import Button from "@mui/material/Button"
import { summaryClass } from "./styles"
import { ChoiceGroup } from "./ui"

const labels = {
  confirmed: "Confirmação", preparing: "Em preparo", ready: "Retirada pronta", departed: "Saiu para entrega",
  completed: "Conclusão", canceled: "Cancelamento", template: "Modelo após 24 h",
}
const states = {
  approval: "Aguardando confirmação", queued: "Na fila", held: "Em espera", sent: "Enviado", delivered: "Entregue",
  read: "Lido", failed: "Falhou", uncertain: "Verificando", suppressed: "Não enviado",
}
const actions = {
  approval: ["approve", "Confirmar envio"], failed: ["retry", "Tentar novamente"],
  sent: ["deliver", "Simular entrega do aviso"], delivered: ["read", "Simular leitura"],
} as const

export type NoticeSnapshot = {
  consent: boolean
  noticesEnabled: string[]
  nextOutcome: string
  notices: { id: number; state: keyof typeof states; body: string; reason: string | null }[]
}

type Props = {
  chat: NoticeSnapshot
  reply: boolean
  manage: boolean
  approve: boolean
  disabled: boolean
  send: (data: object) => Promise<boolean>
}

export default function OrderNotices({ chat, reply, manage, approve, disabled, send }: Props) {
  const attention = chat.notices.filter(n => ["approval", "held", "failed", "uncertain"].includes(n.state)).length
  return <details className="border-t border-rule px-3">
    <summary className={summaryClass}>Avisos de pedidos · {chat.consent ? "Autorizados" : "Sem autorização"}
      {!!attention && <span className="text-danger"> · Revisar ({attention})</span>}
    </summary>
    <div className="grid min-w-0 gap-3 pb-3">
      {reply && <ChoiceGroup label="Simular escolha do cliente" value={chat.consent ? "yes" : "no"}
        options={[["yes", "Aceitar avisos"], ["no", "Recusar avisos"]]} disabled={disabled}
        change={choice => send({ action: "consent", enabled: choice === "yes" })} />}
      <p className="text-sm text-muted">Somente nesta conversa · Custo simulado R$ 0,00. A mensagem PARAR interrompe os avisos.</p>
      {!!chat.notices.length && <ol aria-label="Últimos avisos" className="max-h-72 divide-y divide-rule overflow-y-auto" tabIndex={0}>
        {chat.notices.map(n => {
          const action = Object.hasOwn(actions, n.state) ? actions[n.state as keyof typeof actions] : undefined
          return <li key={n.id} className="flex flex-wrap items-center gap-2 py-2">
            <div className="grow">
              <p>{n.body}</p>
              <strong className={n.state === "failed" ? "text-danger" : ""}>{states[n.state]}</strong>
              {n.reason && <span> · {n.reason}</span>}
            </div>
            {action && (n.state === "approval" ? approve : manage) &&
              <Button variant="outlined" disabled={disabled} onClick={() => send({ action: action[0], noticeId: n.id })}>
                {action[1]}
              </Button>}
          </li>
        })}
      </ol>}
      {manage && <details>
        <summary className={summaryClass}>Configurar avisos e testar falhas</summary>
        <p className="mb-2 text-sm">Etapas ativas nesta conversa. Cancelamentos sempre exigem confirmação da equipe.</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {Object.entries(labels).map(([kind, label]) => {
            const active = chat.noticesEnabled.includes(kind)
            return <Button key={kind} disabled={disabled} variant={active ? "contained" : "outlined"}
              aria-pressed={active} onClick={() => send({ action: "switch", kind, enabled: !active })}>{label}</Button>
          })}
        </div>
        <ChoiceGroup label="Próximo envio simulado" value={chat.nextOutcome} disabled={disabled}
          options={[["sent", "Normal"], ["failed", "Falha"], ["limited", "Limite de 15 s"], ["uncertain", "Sem confirmação"]]}
          change={outcome => send({ action: "outcome", outcome })} />
      </details>}
    </div>
  </details>
}
