import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { readSheet } from "read-excel-file/node"
import writeExcelFile from "write-excel-file/node"
import { parseCsv, toCsv } from "../src/csv.ts"
import { channels as sources } from "../src/channelPrices.ts"
import type { MenuItem, Option } from "../src/catalog.ts"
import type { OrderSource, Station } from "../src/domain.ts"
import { availabilityLabels, maxProducts, type OptionChange, type ProductChange, type ReviewProblem } from "../src/menuChanges.ts"
import { normalize } from "../src/search.ts"
import { money, sourceLabels } from "../src/ticketLabels.ts"
import { decode, ImportError } from "./exports.ts"
import type { MenuContext, MenuProposal } from "./menu.ts"

/*
 * The menu as one table: a row per product, option and add-on, the same in CSV and XLSX (owner decision, 2026-12-22).
 * Rows match by code only. A row or cell that is missing changes nothing. Recipes are not in the file.
 */
const channel = (source: OrderSource) => "Preço " + sourceLabels[source]
const optionChannel = (source: OrderSource) => "Preço da opção " + sourceLabels[source]
const columns = ["Tipo", "Código", "Código do produto", "Produto", "Categoria", "Estação", "Situação", "Preparo (min)", "Preço base",
  ...sources.map(channel), "Grupo", "Mínimo", "Máximo", "Opção", "Preço da opção", ...sources.map(optionChannel), "Versão"]
const productColumns = ["Categoria", "Estação", "Situação", "Preparo (min)", "Preço base", ...sources.map(channel)]
const optionColumns = ["Grupo", "Mínimo", "Máximo", "Opção", "Preço da opção", ...sources.map(optionChannel)]
const kinds = ["Produto", "Opção", "Adicional"] as const
const sheetName = "Cardápio"
const maxRows = 20_000
const maxUnzipped = 20_000_000

type Cell = string | number | undefined
type Row = Record<string, Cell>

const productRow = (item: MenuItem, stationName: (id: Station) => string, version: number): Row => ({
  Tipo: "Produto", Código: item.id, "Código do produto": item.id, Produto: item.name, Categoria: item.category, Estação: stationName(item.station),
  Situação: availabilityLabels[item.availability], "Preparo (min)": item.minutes ?? undefined, "Preço base": item.base,
  ...Object.fromEntries(sources.map(source => [channel(source), item.prices[source]])), Versão: version,
})

function menuRows({ version, items, stations }: Pick<MenuContext, "version" | "items" | "stations">): Row[] {
  const nameOf = (id: Station) => stations.find(s => s.id === id)?.name ?? id
  return items.flatMap(item => {
    const option = (Tipo: string, o: Option): Row => ({ Tipo, Código: o.id, "Código do produto": item.id, Produto: item.name,
      Opção: o.label, "Preço da opção": o.price, ...Object.fromEntries(sources.map(source => [optionChannel(source), o.prices?.[source]])), Versão: version })
    return [productRow(item, nameOf, version),
      ...item.groups.flatMap(g => g.options.map(o => ({ ...option("Opção", o), Grupo: g.label, Mínimo: g.min ?? 1, Máximo: g.max ?? 1 }))),
      ...item.extras.map(o => option("Adicional", o))]
  })
}

/** Text cells are typed as text, so Excel never runs or reformats one. toCsv marks them with an apostrophe. */
export async function writeSheet(menu: Pick<MenuContext, "version" | "items" | "stations">, format: "csv" | "xlsx", template: boolean): Promise<Buffer> {
  const table = [columns, ...(template ? [] : menuRows(menu)).map(row => columns.map(name => row[name]))]
  if (format === "csv") return Buffer.from(toCsv(table))
  const cell = (value: Cell, name = "") => value === undefined ? null : typeof value === "string" ? { value, type: String, format: "@" }
    : { value, type: Number, format: name.startsWith("Preço") ? "#,##0.00" : "0" }
  const heading = (names: string[]) => names.map(value => ({ value, type: String, fontWeight: "bold" as const }))
  const width = (name: string) => ({ width: ["Produto", "Categoria", "Grupo", "Opção"].includes(name) ? 26 : name.startsWith("Código") ? 38 : 16 })
  const active = menu.stations.filter(s => !s.archived).map(s => s.name)
  const categories = [...new Set(menu.items.map(item => item.category))]
  const states = Object.values(availabilityLabels)
  const help: string[][] = [
    ["Tipo", kinds.join(", ")],
    ["Código", "Não altere. Deixe vazio só em linhas novas."],
    ["Código do produto", "Em opções e adicionais de um produto que já existe. Para um produto novo do arquivo, deixe vazio e repita o nome em Produto."],
    ["Categoria", categories.join(", ") || "Texto livre"],
    ["Estação", active.join(", ")],
    ["Situação", states.join(", ") + ". Produtos novos entram arquivados."],
    ["Células vazias", "Não mudam nada."],
    ["Linhas que faltam", "Não mudam nada."],
    ["Preço da opção por canal", "Só onde o canal cobra outro valor. Vazio, a opção usa o Preço da opção."],
    ["remover", "Em um preço por canal, do produto ou da opção, ou no preparo, apaga o valor."],
    ["Versão", "Não altere. Deixe vazio em linhas novas."],
  ]
  const examples: Row[] = [
    { Tipo: "Produto", Produto: "Lanche exemplo", Categoria: "Exemplos", Estação: active[0], "Preparo (min)": 10, "Preço base": 25, "Preço iFood": 28 },
    { Tipo: "Opção", Produto: "Lanche exemplo", Grupo: "Queijo", Mínimo: 0, Máximo: 1, Opção: "Queijo prato", "Preço da opção": 3 },
    { Tipo: "Adicional", Produto: "Lanche exemplo", Opção: "Bacon", "Preço da opção": 5, "Preço da opção iFood": 6 },
  ]
  return writeExcelFile([
    { sheet: sheetName, data: table.map((row, i) => i ? row.map((value, at) => cell(value, columns[at])) : heading(columns)),
      columns: columns.map(width), stickyRowsCount: 1 },
    { sheet: "Exemplos", data: [heading(columns), ...examples.map(row => columns.map(name => cell(row[name], name)))], columns: columns.map(width) },
    { sheet: "Como preencher", data: help.map(row => row.map(value => cell(value))), columns: [{ width: 22 }, { width: 110 }] },
  ]).toBuffer()
}

// Stand-ins put in cells that hold no plain value, so they are reported instead of read as empty.
const formulaMark = "\uE000f", errorMark = "\uE000e"

/**
 * Checks a worksheet before it reaches the reader, which fills every gap up to the last cell and returns a formula
 * without a saved result as empty. The work is linear in the size of the text.
 */
function screenSheet(xml: string) {
  const prefix = /<(\w+:)?worksheet\b/.exec(xml)?.[1] ?? ""
  for (const [, row] of xml.matchAll(new RegExp(`<${prefix}row\\b[^>]{0,400}?\\sr=["'](\\d{1,20})["']`, "g")))
    if (Number(row) > 1_048_576) throw new ImportError("O arquivo XLSX está danificado.")
  const open = `<${prefix}c`, close = `</${prefix}c>`
  return xml.split(close).map((piece, i, all) => {
    if (i === all.length - 1) return piece
    let start = piece.lastIndexOf(open)
    // Skips longer tag names with the same beginning.
    while (start >= 0 && !/[\s>]/.test(piece[start + open.length])) start = start ? piece.lastIndexOf(open, start - 1) : -1
    if (start < 0) return piece + close
    const body = piece.slice(start), end = body.indexOf(">"), tag = body.slice(0, end)
    const [, column = "A", row = "1"] = /\sr=["']([A-Z]*)(\d+)["']/.exec(tag) ?? []
    const mark = body.includes(`<${prefix}f`, end) ? formulaMark : /\st=["']e["']/.test(tag) ? errorMark : ""
    const filled = mark || body.includes(`<${prefix}v`, end) || body.includes(`<${prefix}is`, end)
    if (filled && (column.length > 2 || Number(row) > maxRows + 1))
      throw new ImportError("Há células preenchidas longe da tabela. Apague o que estiver fora dela.")
    if (!mark) return piece + close
    return piece.slice(0, start) + `${open} r="${column}${row}" t="inlineStr"><${prefix}is><${prefix}t>${mark}</${prefix}t></${prefix}is>` + close
  }).join("")
}

/** Opens an XLSX within a size limit, with every formula replaced by a mark. */
export async function readXlsx(bytes: Buffer): Promise<{ line: number; cells: unknown[] }[]> {
  let size = 0
  let files: Record<string, Uint8Array>
  try {
    // Each file is written into a buffer of its declared size, so a false size cannot grow past the limit.
    files = unzipSync(bytes, { filter: file => {
      size += file.originalSize
      if (size > maxUnzipped) throw new ImportError("A planilha é grande demais depois de aberta.")
      return true
    } })
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError("O arquivo XLSX está danificado.")
  }
  if (!files["xl/workbook.xml"]) throw new ImportError("Este arquivo não é uma planilha XLSX.")
  for (const name of Object.keys(files)) if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) files[name] = strToU8(screenSheet(strFromU8(files[name])))
  const book = Buffer.from(zipSync(files, { level: 0 }))
  let rows: unknown[][]
  try { rows = await readSheet(book, sheetName) } catch (error) {
    if (!(error instanceof Error) || error.name !== "SheetNotFoundError") throw new ImportError("O arquivo XLSX está danificado.")
    if ((error as Error & { sheets?: string[] }).sheets?.length !== 1) throw new ImportError(`Deixe a tabela na planilha com o nome ${sheetName}.`)
    try { rows = await readSheet(book) } catch { throw new ImportError("O arquivo XLSX está danificado.") }
  }
  return rows.map((cells, i) => ({ line: i + 1, cells })).filter(row => row.cells.some(cell => cell !== null && cell !== ""))
}

async function readTable(bytes: Buffer) {
  if (!bytes.length) throw new ImportError("O arquivo está vazio.")
  let rows: { line: number; cells: unknown[] }[]
  if (bytes.subarray(0, 2).toString("latin1") === "PK") rows = await readXlsx(bytes)
  else if (bytes.subarray(0, 4).toString("hex") === "d0cf11e0") throw new ImportError("Salve a planilha como XLSX ou CSV. O formato XLS antigo não é aceito.")
  else {
    if (bytes.includes(0)) throw new ImportError("Este arquivo não é CSV nem XLSX.")
    const text = decode(bytes)
    if ((text.match(/"/g)?.length ?? 0) % 2) throw new ImportError("O CSV tem aspas abertas sem fechar.")
    rows = parseCsv(text)
  }
  if (rows.length > maxRows + 1) throw new ImportError(`Importe até ${maxRows.toLocaleString("pt-BR")} linhas por arquivo.`)
  const [header, ...body] = rows
  const titles = header?.cells.map(cell => normalize(String(cell ?? ""))) ?? []
  const at = new Map(columns.map(name => [name, titles.indexOf(normalize(name))]))
  const missing = ["Tipo", "Código", "Código do produto", "Produto"].filter(name => at.get(name)! < 0)
  if (missing.length) throw new ImportError("Faltam colunas na primeira linha: " + missing.join(", ") + ". Use o modelo.")
  const repeated = columns.find(name => titles.filter(title => title === normalize(name)).length > 1)
  if (repeated) throw new ImportError(`A coluna ${repeated} aparece mais de uma vez.`)
  const ignored = titles.flatMap((title, i) => title && !columns.some(name => normalize(name) === title) ? [String(header.cells[i])] : [])
  return { at, body, width: titles.length, ignored }
}

/** Brazilian text prices: 1.234,56, 25,00, 25 or 25.00. "1.234" could mean two values, so it is refused. */
function readNumber(cell: unknown): number | undefined {
  if (typeof cell === "number") return cell
  if (typeof cell !== "string") return undefined
  const text = cell.replace(/^R\$/i, "").replace(/[\s\u00a0]/g, "")
  if (/^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/.test(text)) return Number(text.replaceAll(".", "").replace(",", "."))
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : undefined
}
const remove = "remover"

/** Turns a file into changes. Anything doubtful becomes a problem on its line, and none of that line is used. */
export async function proposeSheet(bytes: Buffer, { version, items, stations, published }: MenuContext): Promise<MenuProposal> {
  const { at, body, width, ignored } = await readTable(bytes)
  const problems: ReviewProblem[] = []
  const notices = ignored.length ? ["Colunas ignoradas: " + ignored.join(", ")] : []
  const same: string[] = []
  let added = 0, updated = 0
  const byId = new Map(items.map(item => [item.id, item]))
  const byName = new Map(items.map(item => [item.name.toLowerCase(), item]))
  const nameOf = (id: Station) => stations.find(s => s.id === id)?.name ?? id
  const earlier = new Map<number, Map<string, MenuItem> | undefined>([[version, byId]])

  type Line = { line: number; kind: typeof kinds[number]; cells: Map<string, unknown>; code: string; product: string; name: string; failed: boolean; base?: Map<string, MenuItem> }
  const fail = (row: { line: number; failed?: boolean }, message: string) => { row.failed = true; problems.push({ line: row.line, message }) }
  const lines: Line[] = []
  for (const { line, cells } of body) {
    const values = new Map<string, unknown>()
    const row: Line = { line, kind: "Produto", cells: values, code: "", product: "", name: "", failed: false }
    if (cells.slice(width).some(cell => cell !== null && cell !== "")) { fail(row, "A linha tem mais colunas que o cabeçalho. Em CSV, separe com ponto e vírgula."); continue }
    for (const [name, index] of at) {
      const cell = index < 0 ? undefined : cells[index]
      if (cell === null || cell === undefined || cell === "") continue
      if (cell === formulaMark) fail(row, `${name} tem uma fórmula. Cole só o valor.`)
      else if (cell === errorMark) fail(row, `${name} tem um erro do Excel.`)
      else if (typeof cell !== "string" && typeof cell !== "number") fail(row, `${name} foi convertido em data ou verdadeiro/falso. Digite o valor de novo.`)
      else if (typeof cell === "string" && cell.length > 100) fail(row, `${name} tem mais de 100 caracteres.`)
      else values.set(name, typeof cell === "string" ? cell.trim() : cell)
    }
    if (row.failed) continue
    const text = (name: string) => String(values.get(name) ?? "")
    Object.assign(row, { code: text("Código"), product: text("Código do produto"), name: text("Produto") })
    const kind = kinds.find(name => normalize(name) === normalize(text("Tipo")))
    if (!kind) { fail(row, "Tipo deve ser " + kinds.join(", ") + "."); continue }
    row.kind = kind
    const stray = (kind === "Produto" ? optionColumns : kind === "Opção" ? productColumns : [...productColumns, "Grupo", "Mínimo", "Máximo"]).filter(name => values.has(name))
    if (stray.length) { fail(row, `Em ${kind}, deixe vazio: ${stray.join(", ")}.`); continue }
    if (values.has("Versão")) {
      const wanted = readNumber(values.get("Versão"))
      if (wanted === undefined || !Number.isInteger(wanted) || wanted < 1 || wanted > version) { fail(row, "Versão desconhecida. Exporte o cardápio de novo."); continue }
      if (!earlier.has(wanted)) {
        const menu = await published(wanted)
        earlier.set(wanted, menu && new Map(menu.map(item => [item.id, item])))
      }
      row.base = earlier.get(wanted)
      if (!row.base) { fail(row, "Versão desconhecida. Exporte o cardápio de novo."); continue }
    }
    lines.push(row)
  }

  /**
   * The new value of a cell, or undefined to leave it. With the exported version known, a cell nobody edited never
   * undoes a later change, and one edited in both places is refused.
   */
  function settle<T>(row: Line, column: string, read: (cell: unknown) => T | undefined, invalid: string, now: T, was: { value: T } | undefined, show: (value: T) => string): T | undefined {
    if (!row.cells.has(column)) return undefined
    const value = read(row.cells.get(column))
    if (value === undefined) { fail(row, `${column}: ${invalid}`); return undefined }
    if (value === now || (was && value === was.value)) return undefined
    if (was && was.value !== now) { fail(row, `${column} mudou no Cardápio depois da exportação. Agora é ${show(now)}.`); return undefined }
    return value
  }
  const readPrice = (cell: unknown) => {
    const value = readNumber(cell)
    if (value === undefined || value < 0 || value > 99999 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-4) return undefined
    return Math.round(value * 100) / 100
  }
  const readWhole = (low: number, high: number) => (cell: unknown) => {
    const value = readNumber(cell)
    return value !== undefined && Number.isInteger(value) && value >= low && value <= high ? value : undefined
  }
  const orRemove = <T>(read: (cell: unknown) => T | undefined) => (cell: unknown) => normalize(String(cell)) === remove ? null : read(cell)
  const readText = (cell: unknown) => String(cell)
  const priceHelp = "use um valor como 25,00.", channelHelp = `use um valor como 25,00 ou ${remove}.`
  const channelNow = (price: number | null) => price === null ? "vazio" : money(price)
  const readStation = (now?: Station) => (cell: unknown) => {
    const found = stations.filter(s => normalize(s.name) === normalize(String(cell)))
    return found.find(s => s.id === now)?.id ?? (found.filter(s => !s.archived).length === 1 ? found.find(s => !s.archived)!.id : undefined)
  }
  const readState = (cell: unknown) => (Object.keys(availabilityLabels) as MenuItem["availability"][]).find(key => normalize(availabilityLabels[key]) === normalize(String(cell)))
  const activeNames = stations.filter(s => !s.archived).map(s => s.name).join(", ")

  /** Every row with the same identity is refused, since neither can be preferred. */
  function distinct(rows: Line[], identity: (row: Line) => string) {
    const groups = new Map<string, Line[]>()
    for (const row of rows) if (!row.failed) groups.set(identity(row), [...groups.get(identity(row)) ?? [], row])
    for (const repeated of groups.values()) if (repeated.length > 1)
      for (const row of repeated) fail(row, "Repetida nas linhas " + repeated.map(r => r.line).join(", ") + ".")
  }

  const changes = new Map<string, ProductChange>()
  const changeOf = (item: MenuItem) => {
    const change = changes.get(item.id) ?? { id: item.id, lines: [] }
    changes.set(item.id, change)
    return change
  }
  const count = (label: string, isNew: boolean, changed: boolean) => {
    if (isNew) added++
    else if (changed) updated++
    else same.push(label)
  }

  const products = lines.filter(row => row.kind === "Produto")
  for (const row of products) {
    if (row.code && row.product && row.code !== row.product) fail(row, "Código e Código do produto são diferentes.")
    else if (!row.code && row.product) fail(row, "Preencha o Código do produto também em Código, ou deixe os dois vazios para um produto novo.")
    else if (row.code && !byId.has(row.code)) fail(row, "Código não encontrado neste cardápio.")
    else if (!row.code && !row.name) fail(row, "Preencha Produto.")
    else if (!row.code && byName.has(row.name.toLowerCase())) fail(row, "Já existe um produto com esse nome. Informe o código dele para alterar.")
  }
  distinct(products, row => row.code ? "id:" + row.code : "name:" + row.name.toLowerCase())
  const fresh = new Map<string, { change: ProductChange; row: Line }>()
  const failedNames = new Set(products.filter(row => row.failed && !row.code).map(row => row.name.toLowerCase()))
  const renamed = new Map<string, string>()
  const categories = new Set(items.map(item => item.category)), newCategories = new Set<string>()
  for (const row of products.filter(row => !row.failed)) {
    const item = byId.get(row.code), old = item && row.base?.get(item.id)
    const was = <T>(value: (from: MenuItem) => T) => old && { value: value(old) }
    const change: ProductChange = { lines: [row.line] }
    const put = <K extends keyof ProductChange>(key: K, value: ProductChange[K] | undefined) => { if (value !== undefined) change[key] = value }
    put("name", item ? settle(row, "Produto", readText, "", item.name, was(i => i.name), String) : row.name)
    if (item && row.name) renamed.set(item.id, row.name.toLowerCase())
    put("category", settle(row, "Categoria", readText, "", item?.category, was(i => i.category), String))
    put("station", settle(row, "Estação", readStation(item?.station), `use uma destas: ${activeNames}.`, item?.station, was(i => i.station), id => nameOf(id!)))
    const state = settle(row, "Situação", readState, "use Disponível, Esgotado ou Arquivado.", item?.availability, was(i => i.availability), key => availabilityLabels[key!])
    if (item) put("availability", state)
    put("minutes", settle(row, "Preparo (min)", orRemove(readWhole(0, 1440)), "use minutos inteiros de 0 a 1440 ou remover.", item?.minutes ?? null, was(i => i.minutes), value => value === null ? "vazio" : String(value)))
    put("base", settle(row, "Preço base", readPrice, priceHelp, item?.base, was(i => i.base), value => money(value!)))
    const prices: NonNullable<ProductChange["prices"]> = {}
    for (const source of sources) {
      const value = settle(row, channel(source), orRemove(readPrice), channelHelp, item?.prices[source] ?? null, was(i => i.prices[source] ?? null), channelNow)
      if (value !== undefined) prices[source] = value
    }
    if (Object.keys(prices).length) change.prices = prices
    if (!item && !row.failed) {
      const missing = [["Categoria", change.category], ["Estação", change.station], ["Preço base", change.base]].filter(([, value]) => value === undefined).map(([name]) => name)
      if (missing.length) fail(row, "Produto novo sem " + missing.join(", ") + ".")
    }
    if (row.failed) { if (!item) failedNames.add(row.name.toLowerCase()); continue }
    if (change.category && !categories.has(change.category)) newCategories.add(change.category)
    const changed = Object.keys(change).length > 1
    if (!item) fresh.set(row.name.toLowerCase(), { change, row })
    else if (changed) changes.set(item.id, { ...change, id: item.id })
    count(item?.name ?? row.name, !item, changed)
  }
  if (newCategories.size) notices.push("Categorias novas: " + [...newCategories].join(", "))

  // Which product each option belongs to: by code, or by name only for a new product in this file.
  const owners = new Map<Line, MenuItem | { change: ProductChange; row: Line }>()
  const options = lines.filter(row => row.kind !== "Produto")
  const listOf = (item: MenuItem, kind: string) => kind === "Opção" ? item.groups.flatMap(g => g.options.map(option => ({ group: g, option })))
    : item.extras.map(option => ({ group: undefined, option }))
  for (const row of options) {
    if (row.product) {
      const item = byId.get(row.product)
      if (!item) { fail(row, "Código do produto não encontrado neste cardápio."); continue }
      if (row.name && row.name.toLowerCase() !== item.name.toLowerCase() && row.name.toLowerCase() !== renamed.get(item.id)
        && row.name.toLowerCase() !== row.base?.get(item.id)?.name.toLowerCase()) { fail(row, `O código do produto é de ${item.name}, não de ${row.name}.`); continue }
      owners.set(row, item)
    } else if (row.code) fail(row, "Preencha o Código do produto. Uma opção vinculada pode estar em vários produtos.")
    else {
      const name = row.name.toLowerCase(), owner = fresh.get(name)
      if (owner) owners.set(row, owner)
      else if (byName.has(name)) fail(row, "Informe o Código do produto que já existe.")
      else fail(row, failedNames.has(name) ? "Corrija antes a linha do produto." : "Informe o Código do produto, ou inclua a linha do produto novo.")
    }
  }
  const isItem = (owner: MenuItem | { change: ProductChange; row: Line }): owner is MenuItem => "groups" in owner
  const ownerKey = (row: Line) => { const owner = owners.get(row)!; return isItem(owner) ? owner.id : "new:" + owner.row.line }
  const label = (row: Line) => String(row.cells.get("Opção") ?? "")
  const group = (row: Line) => String(row.cells.get("Grupo") ?? "")
  distinct(options.filter(row => owners.has(row)), row => JSON.stringify(row.code ? [ownerKey(row), row.kind, row.code] : [ownerKey(row), row.kind, "", group(row).toLowerCase(), label(row).toLowerCase()]))

  // Several rows state the limits of one group, so they must agree.
  const limits = new Map<string, { line: number; min?: number; max?: number }>()
  for (const row of options.filter(row => !row.failed)) {
    const owner = owners.get(row)!
    const item = isItem(owner) ? owner : undefined, old = item && row.base?.get(item.id)
    const found = item && row.code ? listOf(item, row.kind).find(({ option }) => option.id === row.code) : undefined
    if (row.code && !found) { fail(row, "Código não encontrado neste produto."); continue }
    if (!row.code && !label(row)) { fail(row, "Preencha Opção."); continue }
    if (row.kind === "Opção" && !row.code && !group(row)) { fail(row, "Preencha Grupo."); continue }
    if (found?.group && group(row) && group(row) !== found.group.label) { fail(row, `Esta opção é do grupo ${found.group.label}. Mude grupos no Cardápio.`); continue }
    const target = found?.group ?? item?.groups.find(g => g.label.toLowerCase() === group(row).toLowerCase())
    const title = row.kind === "Opção" ? target?.label ?? group(row) : undefined
    if (!row.code && item && (title === undefined ? item.extras : target?.options ?? []).some(o => o.label.toLowerCase() === label(row).toLowerCase())) {
      fail(row, "Já existe uma opção com esse nome. Informe o código dela para alterar."); continue
    }
    const before = found && old ? listOf(old, row.kind).find(({ option }) => option.id === row.code) : undefined
    const was = <T>(value: (from: Option) => T) => before && { value: value(before.option) }
    const option: OptionChange = { ...(found ? { id: row.code } : {}), ...(title === undefined ? {} : { group: title }) }
    const name = found ? settle(row, "Opção", readText, "", found.option.label, was(o => o.label), String) : label(row)
    const price = settle(row, "Preço da opção", readPrice, priceHelp, found?.option.price, was(o => o.price), value => money(value!))
    if (!found && price === undefined && !row.failed) fail(row, "Preencha Preço da opção.")
    const own: NonNullable<OptionChange["prices"]> = {}
    for (const source of sources) {
      const value = settle(row, optionChannel(source), orRemove(readPrice), channelHelp, found?.option.prices?.[source] ?? null, was(o => o.prices?.[source] ?? null), channelNow)
      if (value !== undefined) own[source] = value
    }
    const byChannel = Object.keys(own).length > 0
    const rule: { min?: number; max?: number } = {}
    if (title !== undefined) for (const [key, column, low] of [["min", "Mínimo", 0], ["max", "Máximo", 1]] as const) {
      const from = old?.groups.find(g => g.label === title)
      const value = settle(row, column, readWhole(low, 80), "use um número inteiro de " + low + " a 80.", target ? target[key] ?? 1 : undefined, from && { value: from[key] ?? 1 }, String)
      if (value !== undefined) rule[key] = value
      if (target?.halves && value !== undefined) fail(row, "Grupos meio a meio têm limite fixo de 1.")
    }
    if (row.failed) continue
    const change = isItem(owner) ? changeOf(owner) : owner.change
    if (title !== undefined && Object.keys(rule).length) {
      const key = JSON.stringify([ownerKey(row), title.toLowerCase()])
      const known = limits.get(key)
      const differs = known && (["min", "max"] as const).some(limit => known[limit] !== undefined && rule[limit] !== undefined && known[limit] !== rule[limit])
      if (differs) { fail(row, `Mínimo ou Máximo diferente da linha ${known.line}, do mesmo grupo.`); continue }
      limits.set(key, { line: row.line, ...known, ...rule })
      const listed = change.groups?.find(g => g.label.toLowerCase() === title.toLowerCase())
      if (listed) Object.assign(listed, rule)
      else (change.groups ??= []).push({ label: title, ...rule })
    }
    const changed = !found || name !== undefined || price !== undefined || byChannel || Object.keys(rule).length > 0
    if (!found || name !== undefined || price !== undefined || byChannel) {
      // A new group keeps the spelling of its first row.
      if (!found && !target && title !== undefined) option.group = change.options?.find(o => o.group?.toLowerCase() === title.toLowerCase())?.group ?? title
      ;(change.options ??= []).push({ ...option, ...(name === undefined ? {} : { label: name }), ...(price === undefined ? {} : { price }), ...(byChannel ? { prices: own } : {}) })
    }
    for (const listed of change.groups ?? []) if (option.group && listed.label.toLowerCase() === option.group.toLowerCase()) listed.label = option.group
    if (changed) change.lines!.push(row.line)
    count([item?.name ?? row.name, title, found?.option.label ?? label(row)].filter(Boolean).join(" · "), !found, changed)
  }
  if (!body.length) throw new ImportError("O arquivo não tem linhas para importar.")
  problems.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  const all = [...changes.values()].filter(change => Object.keys(change).length > 2)
  if (items.length + fresh.size > maxProducts) problems.push({ message: `O cardápio aceita até ${maxProducts} produtos.` })
  return { changes: [...all, ...[...fresh.values()].map(entry => entry.change)], problems, action: "Cardápio importado de planilha",
    sheet: { added, updated, same, notices } }
}
