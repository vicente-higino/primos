import type { ChatRow, WhatsappHealth } from "./model.ts"

export type Kind = "robot" | "you" | "person" | "nobody" | "off"
/** The fill of whoever has the chat, the same in the list, over the conversation and in the messages of the agent. */
export const whoFill: Record<Kind, string> = { robot: "bg-[#d8e9f4] text-info", you: "bg-[#d9eee0] text-ok", person: "bg-chip text-ink", nobody: "bg-[#fff2d8] text-warning", off: "bg-chip text-muted" }

/** Who has the conversation. Stopped or off, the agent has none, whatever the chat says. */
export function whoHas(chat: ChatRow, me: string | undefined, health: Pick<WhatsappHealth, "mode" | "stopped">): { kind: Kind; text: string } {
  if (chat.muted) return { kind: "off", text: "Nunca atendido" }
  if (chat.assignee) return chat.assignee === me ? { kind: "you", text: "Com você" } : { kind: "person", text: "Com " + chat.assignee }
  if (chat.state === "human") return { kind: "person", text: "Com a equipe" }
  if (chat.state === "waiting") return { kind: "nobody", text: "Ninguém assumiu" }
  return health.mode === "off" ? { kind: "off", text: "Atendente desligado" } : health.stopped ? { kind: "off", text: "Atendente parado" } : { kind: "robot", text: "Atendente virtual" }
}
