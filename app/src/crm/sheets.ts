import { normalize } from "../search.ts"

export const sheetFields = { name: "Nome", phone: "Telefone", email: "E-mail", birthday: "Aniversário", document: "CPF ou CNPJ", tags: "Etiquetas", label: "Nome do endereço", address: "Endereço", reference: "Referência" } as const
export type SheetField = keyof typeof sheetFields
/** Column number of each field. A missing one is not imported. */
export type SheetMap = Partial<Record<SheetField, number>>
export type SheetPreview = {
  header: string[]; map: SheetMap; rows: number; added: number; filled: number; unchanged: number
  /** Registered with other data. What is saved here stays. */
  conflicts: { line: number; name: string; fields: string[] }[]
  problems: { line: number; reason: string; cells: string[] }[]
  /** False until name and phone have a column. */
  ready: boolean; sample: string[][]
}
const aliases: Record<SheetField, string[]> = { name: ["nome", "cliente", "nome do cliente", "nome completo"], phone: ["telefone", "celular", "whatsapp", "fone", "telefone 1"], email: ["email", "e-mail"], birthday: ["aniversario", "nascimento", "data de nascimento"], document: ["cpf", "cnpj", "cpf/cnpj", "cpf ou cnpj", "documento"], tags: ["etiquetas", "etiqueta", "tags"], label: ["nome do endereco", "tipo de endereco"], address: ["endereco", "endereco completo"], reference: ["referencia", "complemento"] }
export function guessColumns(header: string[]): SheetMap {
  const titles = header.map(normalize)
  return Object.fromEntries((Object.keys(aliases) as SheetField[]).flatMap(f => { const at = titles.findIndex(t => aliases[f].includes(t)); return at < 0 ? [] : [[f, at]] }))
}
