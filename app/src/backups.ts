export type BackupKind = "automatic" | "manual" | "update" | "safety" | "imported"
export type BackupCopy = { name: string; kind: BackupKind; createdAt: string; size: number }
export type Rehearsal = { at: string | null; lastSuccess: string | null; result: "running" | "passed" | "failed" | "space" | "cleanup" }
export const rehearsalLabels = {
  running: "Em andamento", passed: "Concluído com sucesso", failed: "Falhou ou foi interrompido",
  space: "Sem espaço para o teste", cleanup: "Falha ao remover a base de teste",
} satisfies Record<Rehearsal["result"], string>
export type BackupsView = {
  rehearsal?: Rehearsal
  /** Copies, exports and imports carry customer data, so they run only on the server computer or through the managers' address. */
  local: boolean
  copies: BackupCopy[]
  /** Demo databases have no daily copy. */
  daily: boolean
  dailyFailed: boolean
  /** Opened through the managers' address. */
  remote: boolean
  outside: OutsideView | null
}
/** Encrypted copies in a folder outside this computer. */
export type OutsideView = { folder: string; sentAt: string | null; failed: boolean; sameDisk: boolean }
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
