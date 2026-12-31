/** Why an update did not end well. The helper (installer/PrimosService.cs) and the server write only these words. */
export const updateCauses = ["space", "internet", "published", "signature", "damaged", "locked", "busy", "open", "older", "setup",
  "database", "copy", "migration", "start", "slow", "interrupted", "other"] as const
export type UpdateCause = typeof updateCauses[number]

export type UpdateResult = {
  from: string; to: string; at: string
  /** updated; returned to the previous version; failed with nothing changed; closed, when neither version opened. */
  outcome: "updated" | "returned" | "failed" | "closed"
  cause: UpdateCause | ""
  /** The new version had been in use: what was recorded in it is only in the database kept in the data folder. */
  kept: boolean
  /** The technical reason, in the words of whoever found it. */
  problem: string
}
/** Without the technical reason, which may name a folder. */
export type UpdateEnd = Omit<UpdateResult, "problem">
/** What the helper is doing. The server is still open until "switching". */
export type InstallStep = "checking" | "assembling" | "switching"
/** What closing Primos now would interrupt. */
export type UpdateActivity = { orders: number; charges: number }
export type UpdateView = {
  version: string
  /** Updates install only through the Windows service, from a browser on the server PC. */
  ready: boolean
  /** returned: this same version was already tried here and did not work. */
  available: { version: string; notes: string; size: number; returned: boolean } | null
  /** When the published version was last read, or null if it never was. */
  checkedAt: string | null
  /** waiting: downloaded, with something in progress that closing Primos would interrupt. */
  phase: "idle" | "downloading" | "waiting" | "installing"
  step: InstallStep | null
  /** Share of the download or of the files put together, 0 to 100. */
  percent: number
  activity: UpdateActivity | null
  last: UpdateResult | null
}

/** Compares versions like 1.2.10. */
export function newer(offered: string, current: string) {
  const [a, b] = [offered, current].map(text => text.split(".").map(Number))
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at] > b[at]
}

/** Only while the version that tried is still running, not after another one was installed by hand. */
export const updateFailure = <T extends UpdateEnd>(last: T | null, version: string) => last && last.outcome !== "updated" && last.from === version ? last : null

const again = "Toque em Procurar atualizações e tente de novo."
const support = "Continue usando esta versão e avise o suporte antes de tentar de novo."
const causes: Record<UpdateCause, [why: string, next: string]> = {
  space: ["Falta espaço no disco deste computador.", "Apague arquivos que não são do Primos e tente de novo."],
  internet: ["A internet caiu ou está muito lenta.", "Confira a internet e tente de novo. O que já foi baixado é aproveitado."],
  published: ["A versão publicada está incompleta ou fora do ar.", "Tente de novo mais tarde. Se repetir, avise o suporte."],
  signature: ["Não foi possível confirmar que a versão é do Primos.", "Não instale por outro meio. Avise o suporte."],
  damaged: ["Um arquivo chegou com defeito.", again],
  locked: ["Outro programa estava usando os arquivos, como o antivírus.", "Reinicie o computador quando o restaurante estiver fechado e tente de novo."],
  busy: ["Outra atualização estava em andamento.", "Aguarde alguns minutos e tente de novo."],
  open: ["O Primos também estava aberto fora do serviço do Windows.", "Feche a outra janela do Primos e tente de novo."],
  older: ["A versão baixada não é mais nova que esta.", "Toque em Procurar atualizações."],
  setup: ["O instalador do Windows não terminou.", "Reinicie o computador quando o restaurante estiver fechado e tente de novo."],
  database: ["A base de dados não abriu na versão nova.", support],
  copy: ["A cópia dos dados antes de atualizar falhou.", "Confira o disco e toque em Salvar e testar cópia antes de tentar de novo."],
  migration: ["A base de dados não aceitou as mudanças da versão nova.", support],
  start: ["A versão nova não abriu.", support],
  slow: ["A versão nova demorou demais para responder.", "Tente de novo com o restaurante fechado. Se repetir, avise o suporte."],
  interrupted: ["O computador desligou ou o Primos foi fechado durante a atualização.", "Confira a energia do computador e tente de novo."],
  other: ["A atualização não terminou.", "Tente de novo. Se repetir, avise o suporte."],
}

/** What the operator needs to know about an update that did not end well. */
export function explainUpdate(result: UpdateEnd) {
  const [why, next] = causes[result.cause || "other"]
  const to = result.to ? " para " + result.to : ""
  return {
    title: result.outcome === "returned" ? `Atualização${to} desfeita. A versão ${result.from} voltou.` : result.outcome === "closed" ? `Atualização${to} não terminou` : `Não atualizou${to}`,
    why,
    data: result.kept ? "Os dados voltaram ao momento da atualização. O que foi registrado depois está guardado neste computador, fora do Primos."
      : result.outcome === "returned" ? "Pedidos e pagamentos estão como antes da atualização." : "Pedidos e pagamentos não foram alterados.",
    next: result.kept ? "Confira os últimos pedidos e pagamentos e avise o suporte. Não apague nada da pasta de dados." : next,
  }
}

export const activityText = ({ orders, charges }: UpdateActivity) => [
  orders ? orders === 1 ? "1 pedido em andamento" : `${orders} pedidos em andamento` : "",
  charges ? charges === 1 ? "1 cobrança aberta" : `${charges} cobranças abertas` : "",
].filter(Boolean).join(" · ")
