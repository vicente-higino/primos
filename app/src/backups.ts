export type BackupKind = "automatic" | "hourly" | "manual" | "update" | "safety" | "imported"
export type BackupSchedule = { mode: "daily" } | { mode: "hourly" } | { mode: "window"; start: string; end: string }
export const hourlyKept = 24
export type BackupCopy = { name: string; kind: BackupKind; createdAt: string; size: number }
export type Rehearsal = { at: string | null; lastSuccess: string | null; result: "running" | "passed" | "failed" | "space" | "cleanup" }
export const rehearsalLabels = {
  running: "Em andamento", passed: "Concluído com sucesso", failed: "Falhou ou foi interrompido",
  space: "Sem espaço para o teste", cleanup: "Falha ao remover a base de teste",
} satisfies Record<Rehearsal["result"], string>
/** Why a local copy could not be saved. */
export type CopyProblem = "space" | "tools" | "failed"
/** Why the last copy did not reach the folder outside. */
export type OutsideProblem = "missing" | "denied" | "space" | "damaged" | "failed"
export type BackupsView = {
  /** The same reading that Diagnóstico shows. */
  health: BackupHealth | "unavailable"
  rehearsal?: Rehearsal
  /** Copies, exports and imports carry customer data, so they run only on the server computer or through the managers' address. */
  local: boolean
  copies: BackupCopy[]
  /** Demo databases have no daily copy. */
  daily: boolean
  schedule: BackupSchedule
  dailyFailed: boolean
  /** Opened through the managers' address. */
  remote: boolean
  outside: OutsideView | null
}
/** Encrypted copies in a folder outside this computer. */
export type OutsideView = { sentAt: string | null; failed: boolean; sameDisk: boolean }
/** What the owner has to know about the copies. No file names, folders or customer data. */
export type BackupHealth = {
  rehearsal?: Rehearsal
  /** Newest copy made here, and whether that very copy was restored in a rehearsal. */
  latest: string | null; latestTested: boolean
  /** Last try of any local copy. Null: none since this was first recorded. */
  attempt: { at: string; problem: CopyProblem | null } | null
  daily: boolean; dailyFailed: boolean; overdue: boolean
  hourlyFailed?: boolean
  hourlyOverdue?: boolean
  scheduleDamaged?: boolean
  /** Duration of the last rehearsal that passed. */
  seconds: number | null
  outside: OutsideHealth | null
}
export type OutsideHealth = {
  sentAt: string | null; failed: boolean; late: boolean
  failedAt: string | null; problem: OutsideProblem | null
  /** Last time a file from the folder was opened with its password and restored in a rehearsal. */
  testedAt: string | null
}
export type OutsideTest = { result: Rehearsal["result"] }
export const outsidePassword = { min: 12, max: 128 }
/** First bytes of an encrypted copy, so the browser can ask for its password before sending it. */
export const encryptedMark = "PRIMOS-COPIA-1\n"
export type BackupDetails = { orders: number; customers: number; logins: string[] }
export type RestorePreview = { copy: BackupDetails; current: { orders: number; customers: number } }

/** Parts of a copy that can be imported on their own. The rest depends on this computer's orders, accounts or devices. */
export const importParts = {
  menu: { label: "Cardápio" },
  customers: { label: "Clientes" },
  areas: { label: "Áreas de entrega" },
} as const
export type ImportPart = keyof typeof importParts
export const partNames = Object.keys(importParts) as ImportPart[]
export type PartChanges = {
  current: number
  copy: number
  /** False when the copy brings nothing new. */
  changed: boolean
  lines: { label: string; value: string }[]
  /** Why this part cannot be imported. */
  problem?: string
}
export type PartsPreview = Record<ImportPart, PartChanges>

export const exportsList = {
  orders: { label: "Pedidos", period: true },
  payments: { label: "Recebimentos", period: true },
  customers: { label: "Clientes", period: false },
  menu: { label: "Cardápio", period: false },
  stock: { label: "Estoque", period: false },
} as const
export type ExportName = keyof typeof exportsList
export const exportNames = Object.keys(exportsList) as ExportName[]

export type CustomerImport = {
  /** New profiles found in the file, or saved when the import was confirmed. */
  added: number
  /** Phones that already have a profile. Import never changes them. */
  existing: number
  problems: { line: number; reason: string }[]
}
