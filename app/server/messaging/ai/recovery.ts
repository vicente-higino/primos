import { aiWithdrawal } from "../../../src/guide.ts"
import { normalize } from "../../../src/search.ts"
import type { Tx } from "../../stock.ts"

export const renewal = "Cliente renovou a autorização. Confira antes de retomar"
export const takeover = "Atendimento pela equipe"
export const outage = "Conversa interrompida. Confira as mensagens recuperadas"

export function risk(body: string) {
  const text = normalize(body)
  if (/^cancelar avisos[.!]?$/.test(text)) return
  if (/^((por favor|pfv?r?)[, ]+)?(parar|sair|stop)([, ]+(por favor|pfv?r?))?[.!]*$/.test(text) ||
      /\b(sem ia|nao (?:quero|autorizo|use|aceito) (?:mais |a |o |usar |uso de |ser atendid[oa] por |um |uma )*(?:ia|robo|bot|inteligencia artificial)|revogo (?:a )?(?:autorizacao|permissao))\b/.test(text))
    return aiWithdrawal
  if (/\b(alerg\w*|anafil\w*|intoleran\w*|celiac\w*|contaminacao cruzada|nao (posso|pode) (comer|consumir|ingerir)|nem tracos|tracos de)\b/.test(text)) return "Alergia ou restrição alimentar"
  if (/\b(cancel\w*|estorno|reembolso|desisti)\b/.test(text)) return "Cancelamento ou reembolso"
  if (/\b(atendente|humano|pessoa)\b/.test(text)) return "Cliente pediu atendimento humano"
  if (/\b(nao sei|em duvida|mudei de ideia|quero mudar|quero trocar|corrigindo|na verdade|talvez|nao era|nao quero)\b/.test(text))
    return "Intenção incerta ou correção"
}

// Caller holds the conversation lock. Never schedule a retry or overwrite the cart.
export async function pause(tx: Tx, id: string, actor: string, reason: string, assignee: string | null) {
  await tx.conversation.update({ where: { id }, data: {
    aiPause: reason, mode: assignee ? "human" : "waiting", replyAt: null, version: { increment: 1 },
    audit: { create: { actor, action: "IA pausada · " + reason } },
  } })
  return { paused: reason }
}
