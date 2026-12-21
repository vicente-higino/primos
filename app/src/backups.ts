export type BackupKind = "automatic" | "manual" | "update" | "safety" | "imported"
export type BackupCopy = { name: string; kind: BackupKind; createdAt: string; size: number }
export type BackupsView = {
  /** Copies, exports and imports carry customer data, so they run only on the server computer. */
  local: boolean
  copies: BackupCopy[]
  /** Demo databases have no daily copy. */
  daily: boolean
  dailyFailed: boolean
  outside: OutsideView | null
}
/** Encrypted copies in a folder outside this computer. */
export type OutsideView = { folder: string; sentAt: string | null; failed: boolean; sameDisk: boolean }
export const outsidePassword = { min: 12, max: 128 }
/** First bytes of an encrypted copy, so the browser can ask for its password before sending it. */
export const encryptedMark = "PRIMOS-COPIA-1\n"
export type BackupDetails = { orders: number; customers: number; logins: string[] }
export type RestorePreview = { copy: BackupDetails; current: { orders: number; customers: number } }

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
