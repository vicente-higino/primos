import assert from "node:assert/strict"
import test from "node:test"
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate"
import { db } from "../server/db.ts"
import { ImportError } from "../server/exports.ts"
import { changeMenu, currentMenu, MenuConflict, MenuInvalid, publish } from "../server/menu.ts"
import { proposeSheet, writeSheet } from "../server/menuSheet.ts"
import { saveOrder } from "../server/orders.ts"
import { stationList } from "../server/stations.ts"
import type { MenuItem } from "../src/catalog.ts"
import { parseCsv, toCsv } from "../src/csv.ts"
import { bulkChanges, type BulkEdit } from "../src/menuChanges.ts"
import { audit, isolated, sale, setup } from "./operations.ts"

// Bulk edits and spreadsheets. Run against a fresh, migrated verify_ database with PRIMOS_TEST=1.

type Table = Record<string, string>[]
const send = (bytes: Buffer, digest?: string) => changeMenu(audit, menu => proposeSheet(bytes, menu), digest)
async function exported(format: "csv" | "xlsx" = "csv") {
  return writeSheet({ ...await currentMenu(), stations: await stationList() }, format, false)
}
async function table(): Promise<Table> {
  const [header, ...rows] = parseCsv((await exported()).toString())
  return rows.map(row => Object.fromEntries(header.cells.map((name, i) => [name, row.cells[i] ?? ""])))
}
const headings = ["Tipo", "Código", "Código do produto", "Produto", "Categoria", "Estação", "Situação", "Preparo (min)", "Preço base", "Preço iFood", "Grupo", "Mínimo", "Máximo", "Opção", "Preço da opção", "Versão"]
const file = (rows: Table) => Buffer.from(toCsv([headings, ...rows.map(row => headings.map(name => row[name] ?? ""))]))
async function confirm(bytes: Buffer) {
  const review = await send(bytes)
  assert.deepEqual(review.problems, [])
  return send(bytes, review.digest)
}
async function refused(rows: Table, message: RegExp, count = 1) {
  const before = await db.menuRevision.count()
  const review = await send(file(rows))
  assert.equal(review.problems.length, count, JSON.stringify(review.problems))
  for (const problem of review.problems) assert.match(problem.message, message)
  await assert.rejects(send(file(rows), review.digest), MenuInvalid, "problems block publishing")
  assert.equal(await db.menuRevision.count(), before)
}
const byName = async (name: string) => (await currentMenu()).items.find(item => item.name === name)!
const optionsOf = (item: MenuItem) => item.groups.flatMap(g => g.options)

test("menu spreadsheets and bulk edits", { skip: !isolated }, async t => {
  await setup()
  const placed = await saveOrder(await sale(), audit, false)
  const first = await currentMenu()
  const recipes = (items: MenuItem[]) => items.map(i => [i.id, i.parts, i.removable, i.groups.map(g => g.options.map(o => [o.id, o.parts])), i.extras.map(o => [o.id, o.parts])])

  await t.test("an untouched export changes nothing, in both formats", async () => {
    const rows = first.items.length + first.items.flatMap(i => [...optionsOf(i), ...i.extras]).length
    for (const format of ["csv", "xlsx"] as const) {
      const review = await send(await exported(format))
      assert.deepEqual([review.products, review.problems, review.sheet!.same.length], [[], [], rows], format)
      await assert.rejects(send(await exported(format), review.digest), /Nada para alterar/)
    }
    for (const format of ["csv", "xlsx"] as const)
      await assert.rejects(send(await writeSheet({ ...first, stations: await stationList() }, format, true)), /não tem linhas/)
    assert.equal((await currentMenu()).version, first.version)
  })

  await t.test("updates and additions publish as one revision and keep recipes, IDs and history", async () => {
    const rows = await table()
    const item = first.items.find(i => i.groups.length && i.extras.length)!
    const option = optionsOf(item)[0]
    const product = rows.find(r => r.Tipo === "Produto" && r.Código === item.id)!
    Object.assign(product, { "Preço base": "1.234,56", "Preço iFood": "R$ 40", "Preparo (min)": "12" })
    Object.assign(rows.find(r => r.Código === option.id && r["Código do produto"] === item.id)!, { Opção: "=Opção, \"nova\"", "Preço da opção": "7.5" })
    rows.push({ Tipo: "Opção", Produto: "Produto de teste", Grupo: "Molho", Mínimo: "0", Máximo: "1", Opção: "Alho", "Preço da opção": "2" },
      { Tipo: "Produto", Produto: "Produto de teste", Categoria: "Testes", Estação: "Embalagem", Situação: "Disponível", "Preço base": "10" },
      { Tipo: "Adicional", Produto: "Produto de teste", Opção: "Farofa", "Preço da opção": "1,5" },
      { Tipo: "Adicional", "Código do produto": item.id, Opção: "Adicional de teste", "Preço da opção": "3" })
    rows.find(r => r.Tipo === "Produto" && r.Código !== item.id)!.Situação = "esgotado"
    const names = (await db.station.findUniqueOrThrow({ where: { id: "Packing" } })).name
    rows.find(r => r.Produto === "Produto de teste" && r.Tipo === "Produto")!.Estação = names
    const bytes = file(rows), review = await send(bytes)
    assert.deepEqual(review.problems, [])
    assert.deepEqual([review.sheet!.added, review.sheet!.updated], [4, 3])
    assert.match(review.sheet!.notices.join(), /Categorias novas: Testes/)
    assert.equal(await db.menuRevision.count(), first.version, "reviewing writes nothing")
    assert.equal((await send(bytes, review.digest)).version, first.version + 1)

    const { items, version } = await currentMenu()
    assert.equal(version, first.version + 1)
    const changed = items.find(i => i.id === item.id)!
    assert.deepEqual([changed.base, changed.prices.iFood, changed.minutes], [1234.56, 40, 12])
    assert.deepEqual([optionsOf(changed)[0].id, optionsOf(changed)[0].label, optionsOf(changed)[0].price], [option.id, "=Opção, \"nova\"", 7.5])
    assert.equal(changed.extras.at(-1)!.label, "Adicional de teste")
    const added = items.find(i => i.name === "Produto de teste")!
    assert.equal(added.availability, "archived")
    assert.deepEqual([added.parts.map(p => [p.name, p.amount]), added.groups[0].min, added.extras[0].price, added.limit], [[["Produto de teste", 1]], 0, 1.5, 1])
    assert.ok(added.parts[0].ingredientId)
    const kept = recipes(items.slice(0, first.items.length).map(i => ({ ...i, extras: i.extras.filter(o => o.label !== "Adicional de teste") })))
    assert.deepEqual(kept, recipes(first.items))
    assert.deepEqual((await db.menuRevision.findUniqueOrThrow({ where: { version: first.version } })).items, JSON.parse(JSON.stringify(first.items)), "published history is untouched")
    const order = await db.order.findUniqueOrThrow({ where: { id: placed.id }, include: { lines: true } })
    assert.deepEqual([order.menuVersion, Number(order.total), order.lines[0].name], [first.version, placed.total, placed.lines[0].name])
    assert.ok(await db.managementEvent.findFirst({ where: { action: "Cardápio importado de planilha", actor: audit.actor } }))
    // A label that looks like a formula goes out as text and comes back the same.
    assert.match((await exported()).toString(), /'=Opção/)
    for (const format of ["csv", "xlsx"] as const) assert.deepEqual((await send(await exported(format))).products, [], format)
  })

  await t.test("doubtful rows are refused and named by line", async () => {
    const [a, b] = (await currentMenu()).items.filter(i => i.groups.length)
    const product = (item: MenuItem, more: Record<string, string> = {}) => ({ Tipo: "Produto", Código: item.id, "Código do produto": item.id, ...more })
    const option = (item: MenuItem, more: Record<string, string> = {}) => ({ Tipo: "Opção", Código: optionsOf(item)[0].id!, "Código do produto": item.id, ...more })
    await refused([product(a, { "Preço base": "5" }), product(a, { "Preço base": "6" })], /Repetida nas linhas 2, 3/, 2)
    await refused([option(a, { "Preço da opção": "5" }), option(a)], /Repetida/, 2)
    await refused([{ Tipo: "Produto", Produto: a.name.toUpperCase(), "Preço base": "5" }], /Já existe um produto com esse nome/)
    await refused([{ Tipo: "Produto", Código: "nada", "Código do produto": "nada" }], /Código não encontrado/)
    await refused([{ ...product(a), "Código do produto": b.id }], /diferentes/)
    await refused([{ ...option(a), "Código do produto": "" }], /Preencha o Código do produto/)
    await refused([{ ...option(a), Produto: b.name }], /código do produto é de/)
    await refused([{ Tipo: "Opção", "Código do produto": a.id, Grupo: a.groups[0].label, Opção: a.groups[0].options[0].label, "Preço da opção": "1" }], /Já existe uma opção/)
    await refused([option(a, { Grupo: "Outro grupo" })], /Mude grupos no Cardápio/)
    await refused([{ Tipo: "Opção", Produto: a.name, Grupo: "X", Opção: "Y", "Preço da opção": "1" }], /Informe o Código do produto que já existe/)
    for (const price of ["1.234", "-5", "5,123", "abc", "1,234.56", "100000"]) await refused([product(a, { "Preço base": price })], /Preço base: use um valor/)
    await refused([product(a, { Estação: "Lua" })], /Estação: use uma destas/)
    await refused([product(a, { Situação: "Talvez" })], /Situação: use/)
    await refused([product(a, { Grupo: "X" })], /deixe vazio: Grupo/)
    await refused([option(a, { Categoria: "X" })], /deixe vazio: Categoria/)
    await refused([{ Tipo: "Combo", Produto: "X" }], /Tipo deve ser/)
    await refused([{ Tipo: "Produto", Produto: "Sem dados" }], /Produto novo sem Categoria, Estação, Preço base/)
    await refused([product(a, { Produto: b.name })], /Mais de um produto ficaria com esse nome/)
    await refused([product(a, { Versão: "9999" })], /Versão desconhecida/)
    await refused(["0", "1"].map(min => ({ Tipo: "Opção", "Código do produto": a.id, Grupo: "Novo", Mínimo: min, Opção: "Opção " + min, "Preço da opção": "1" })), /diferente da linha 2/)
    // Good rows beside a bad one stay out too.
    const rows = [product(a, { "Preço base": "77" }), product(b, { "Preço base": "x" })]
    await refused(rows, /Preço base/)
    assert.notEqual((await byName(a.name)).base, 77)
    // Names can be exchanged, and an option row may still carry the old one.
    await confirm(file([product(a, { Produto: b.name }), product(b, { Produto: a.name }), option(a, { Produto: a.name })]))
    assert.equal((await byName(b.name)).id, a.id)
    await confirm(file([product(a, { Produto: a.name }), product(b, { Produto: b.name })]))
  })

  await t.test("empty cells keep values and only remover erases them", async () => {
    const item = (await currentMenu()).items.find(i => i.prices.iFood !== undefined)!
    const row = { Tipo: "Produto", Código: item.id, "Código do produto": item.id }
    assert.deepEqual((await send(file([row]))).products, [])
    await confirm(file([{ ...row, "Preço iFood": "remover", "Preparo (min)": "Remover" }]))
    const after = await byName(item.name)
    assert.deepEqual([after.prices.iFood, after.minutes], [undefined, null])
  })

  await t.test("an older export never undoes later changes", async () => {
    const old = await table()
    const { version, items } = await currentMenu()
    const item = items[0]
    await publish({ version, product: { ...item, base: 91 } }, "test")
    assert.deepEqual((await send(file(old))).products, [], "cells nobody edited are left alone")
    const row = old.find(r => r.Código === item.id && r.Tipo === "Produto")!
    await refused([{ ...row, "Preço base": "50" }], /mudou no Cardápio depois da exportação. Agora é R\$\s91,00/)
    await confirm(file([{ ...row, Categoria: "Outra" }]))
    assert.deepEqual([(await byName(item.name)).base, (await byName(item.name)).category], [91, "Outra"])
  })

  await t.test("a stale, different or failed confirmation leaves the menu as it was", async () => {
    const { version, items } = await currentMenu()
    const row = (base: string) => file([{ Tipo: "Produto", Código: items[0].id, "Código do produto": items[0].id, "Preço base": base }])
    const review = await send(row("20"))
    await assert.rejects(send(row("21"), review.digest), MenuConflict, "another file")
    await publish({ version, product: { ...items[1], base: items[1].base + 1 } }, "test")
    await assert.rejects(send(row("20"), review.digest), MenuConflict, "another version")
    // The last write of the transaction fails after the revision and a new ingredient were written.
    const again = await send(row("20")), counts = async () => [await db.menuRevision.count(), await db.ingredient.count(), await db.managementEvent.count()]
    const fresh = Buffer.concat([row("20"), Buffer.from(toCsv([headings.map(name => ({ Tipo: "Produto", Produto: "Nunca gravado", Categoria: "X", Estação: "", "Preço base": "5" })[name] ?? "")]).slice(1))])
    assert.equal((await send(fresh)).problems.length, 1)
    const before = await counts()
    await db.$executeRawUnsafe(`CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''teste''; END'`)
    await db.$executeRawUnsafe(`CREATE TRIGGER fail_audit BEFORE INSERT ON "ManagementEvent" FOR EACH ROW EXECUTE FUNCTION fail_audit()`)
    try {
      const station = (await stationList()).find(s => !s.archived)!.name
      const added = file([{ Tipo: "Produto", Produto: "Nunca gravado", Categoria: "X", Estação: station, "Preço base": "5" }])
      await assert.rejects(send(added, (await send(added)).digest))
      await assert.rejects(send(row("20"), again.digest))
    } finally { await db.$executeRawUnsafe(`DROP FUNCTION fail_audit() CASCADE`) }
    assert.deepEqual(await counts(), before)
    assert.equal(await byName("Nunca gravado"), undefined)
  })

  await t.test("linked options change together and conflicting requests are refused", async () => {
    const { version, items } = await currentMenu()
    const source = items.find(i => i.availability === "active" && i.groups.some(g => (g.max ?? 1) === 1 && !g.linkId && !g.halves && g.options.length > 1))!
    const target = items.find(i => i.id !== source.id && i.availability === "active" && !i.groups.length && !i.components)!
    const shared = source.groups.find(g => (g.max ?? 1) === 1 && !g.halves && g.options.length > 1)!
    await publish({ version, product: { ...target, groups: [{ ...shared, linkId: "link-de-teste" }] } }, "test")
    const id = shared.options[0].id!
    const row = (item: MenuItem, more: Record<string, string>) => ({ Tipo: "Opção", Código: id, "Código do produto": item.id, ...more })
    await refused([row(source, { Opção: "Um" }), row(target, { Opção: "Dois" })], /valores diferentes/)
    const bytes = file([row(source, { Opção: "Renomeada", "Preço da opção": "13" }),
      ...[["4", source], ["6", target]].map(([price, item]) => ({ Tipo: "Opção", "Código do produto": (item as MenuItem).id, Grupo: shared.label, Opção: "Nova dos dois", "Preço da opção": price as string }))])
    await confirm(bytes)
    const read = async (item: MenuItem) => (await byName(item.name)).groups.find(g => g.label === shared.label)!.options
    const a = await read(source), b = await read(target)
    assert.deepEqual(a.map(o => [o.id, o.label]), b.map(o => [o.id, o.label]))
    assert.deepEqual([a[0].label, a[0].price, b[0].price, a.at(-1)!.price, b.at(-1)!.price], ["Renomeada", 13, shared.options[0].price, 4, 6])
    const only = await send(file([row(source, { Opção: "Outra vez" })]))
    assert.deepEqual(only.products.map(p => [p.name, p.linked]).sort(), [[source.name, false], [target.name, true]].sort())
  })

  await t.test("bulk edits move stations with their recipes and adjust prices exactly", async () => {
    const { items } = await currentMenu()
    const chosen = items.filter(i => i.availability === "active" && i.base > 0 && !i.components).slice(0, 3)
    const ids = chosen.map(i => i.id)
    const run = (edit: BulkEdit, digest?: string) => changeMenu(audit, async menu => ({ changes: bulkChanges(menu.items, ids, edit), action: "Cardápio alterado em lote" }), digest)
    const station = (await stationList()).find(s => !s.archived && chosen.every(i => i.station !== s.id))!.id
    const edit: BulkEdit = { category: "Lote", station, availability: "soldOut", price: { kind: "percent", value: 10, targets: ["base", "extras"] } }
    const review = await run(edit)
    assert.deepEqual(review.problems, [])
    assert.deepEqual(review.products.filter(p => !p.linked).map(p => p.id).sort(), [...ids].sort())
    await run(edit, review.digest)
    const after = (await currentMenu()).items
    for (const was of chosen) {
      const now = after.find(i => i.id === was.id)!
      assert.deepEqual([now.category, now.station, now.availability, now.base], ["Lote", station, "soldOut", Math.round(was.base * 110 + 1e-9) / 100])
      assert.deepEqual(now.parts.map(p => p.station), was.parts.map(p => p.station === was.station ? station : p.station))
      assert.deepEqual(now.extras.map(o => o.price === 0), was.extras.map(o => o.price === 0))
      assert.deepEqual(now.parts.map(p => p.ingredientId), was.parts.map(p => p.ingredientId))
    }
    const below = await run({ price: { kind: "amount", value: -9999, targets: ["base"] } })
    assert.equal(below.problems.length, ids.length)
    await assert.rejects(run({ price: { kind: "amount", value: -9999, targets: ["base"] } }, below.digest), MenuInvalid)
    const fixed = await run({ price: { kind: "fixed", value: 30 } })
    await run({ price: { kind: "fixed", value: 30 } }, fixed.digest)
    assert.ok((await currentMenu()).items.filter(i => ids.includes(i.id)).every(i => i.base === 30))
    assert.deepEqual((await currentMenu()).items.filter(i => !ids.includes(i.id)).map(i => i.base), after.filter(i => !ids.includes(i.id)).map(i => i.base))
  })

  await t.test("malformed, disguised and oversized files are refused before anything is read as data", async () => {
    const xlsx = await exported("xlsx")
    const sheet = "xl/worksheets/sheet1.xml"
    const edited = (change: (xml: string) => string) => {
      const files = unzipSync(xlsx), xml = strFromU8(files[sheet]), next = change(xml)
      assert.notEqual(next, xml, "the edit applied")
      return Buffer.from(zipSync({ ...files, [sheet]: strToU8(next) }))
    }
    const bad = async (bytes: Buffer, message: RegExp) => assert.rejects(send(bytes), (error: Error) => error instanceof ImportError && message.test(error.message) || assert.fail(String(error)))
    await bad(Buffer.alloc(0), /vazio/)
    await bad(Buffer.from("PK\x03\x04lixo"), /danificado/)
    await bad(xlsx.subarray(0, 3000), /danificado/)
    await bad(Buffer.from(zipSync({ "a.txt": strToU8("x") })), /não é uma planilha/)
    await bad(Buffer.from("d0cf11e0a1b11ae1", "hex"), /XLS antigo/)
    await bad(Buffer.from("T\0i\0p\0o\0"), /não é CSV nem XLSX/)
    await bad(Buffer.from("Tipo;Código\r\n"), /Faltam colunas/)
    await bad(Buffer.from(file([]).toString().trim() + ";Tipo\r\nProduto"), /mais de uma vez/)
    await bad(Buffer.from(file([]).toString() + 'Produto;"aberto'), /aspas/)
    await bad(Buffer.from(zipSync({ "xl/workbook.xml": new Uint8Array(30_000_000) })), /grande demais/)
    await bad(edited(xml => xml.replace("</sheetData>", '<row r="1048576"><c r="A1048576"><v>1</v></c></row></sheetData>')), /longe da tabela/)
    await bad(edited(xml => xml.replace("</sheetData>", '<row r="999999999"/></sheetData>')), /danificado/)
    await bad(edited(xml => xml.replace("</row>", "")), /danificado/)
    // A formula with no saved result must not pass for an empty cell.
    const item = (await currentMenu()).items[0]
    const formula = await send(edited(xml => xml.replace(/<c r="I2"[^>]*>.*?<\/c>/, '<c r="I2"><f>1+1</f></c>')))
    assert.deepEqual(formula.problems, [{ line: 2, message: "Preço base tem uma fórmula. Cole só o valor." }], item.name)
    assert.match((await send(edited(xml => xml.replace(/<c r="I2"[^>]*>.*?<\/c>/, '<c r="I2" t="e"><v>#REF!</v></c>')))).problems[0].message, /erro do Excel/)
    assert.match((await send(edited(xml => xml.replace(/<c r="I2"[^>]*>.*?<\/c>/, '<c r="I2" t="b"><v>1</v></c>')))).problems[0].message, /data ou verdadeiro/)
    // Unquoted decimal commas in a comma-separated file shift the row.
    const shifted = await send(Buffer.from("Tipo,Código,Código do produto,Produto,Preço base\nProduto,,,X,25,00"))
    assert.match(shifted.problems[0].message, /mais colunas/)
  })
})
