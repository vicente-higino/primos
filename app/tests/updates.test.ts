import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto"
import { mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { brotliCompressSync, constants } from "node:zlib"
import { explainUpdate, newer, updateCauses } from "../src/updates.ts"
import { onTrial } from "../server/trial.ts"
import { downloadFile, downloadPieces, missingPieces, Offline, piecesSize, readList, writeList, type PackedFile } from "../server/updateFiles.ts"
import { openRelease } from "../server/releaseFile.ts"
import { latestResult } from "../server/updates.ts"

test("versions compare by number", () => {
  assert.ok(newer("0.10.0", "0.9.9"))
  assert.ok(newer("1.0.0", "0.99.99"))
  assert.ok(!newer("0.3.0", "0.3.0"))
  assert.ok(!newer("0.2.9", "0.3.0"))
})

test("only files that no installed one matches are downloaded, neighbours together", () => {
  const file = (path: string, digit: string, offset: number, packed: number) => ({ path, sha256: digit.repeat(64), size: packed * 2, offset, packed })
  const offered = [file("app/a b.js", "a", 0, 10), file("app/same.js", "b", 10, 10), file("app/c.js", "c", 20, 10), file("app/copy of c.js", "c", 20, 10),
    file("maps/large", "d", 30, 5_000_000), file("node/node.exe", "e", 5_000_030, 10)]
  assert.deepEqual(readList(writeList(offered)), offered)
  // Found by content, so a file that moved is not downloaded again.
  const pieces = missingPieces(offered, [file("app/old name.js", "b", 0, 1), file("maps/large", "d", 0, 1)])
  assert.deepEqual(pieces.map(({ start, end, files }) => [start, end, files.map(each => each.path)]), [[0, 30, ["app/a b.js", "app/c.js"]], [5_000_030, 5_000_040, ["node/node.exe"]]])
  assert.equal(piecesSize(pieces), 40)
  assert.deepEqual(missingPieces(offered, offered), [])
  assert.throws(() => readList("not a list"))
})

test("only a release signed with the right key is accepted", () => {
  const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 })
  const { privateKey, publicKey } = pair()
  const release = { version: "1.2.3", file: "Primos-Setup-1.2.3.exe", size: 10, sha256: "a".repeat(64), notes: "" }
  const manifest = Buffer.from(JSON.stringify(release))
  const signed = (data: Buffer, key = privateKey) => sign("sha256", data, key).toString("base64")
  assert.deepEqual(openRelease(manifest, signed(manifest) + "\n", publicKey), release)
  assert.throws(() => openRelease(Buffer.from(manifest.toString().replace("1.2.3", "9.9.9")), signed(manifest), publicKey), /assinatura/)
  assert.throws(() => openRelease(manifest, signed(manifest, pair().privateKey), publicKey), /assinatura/)
  assert.throws(() => openRelease(manifest, "", publicKey), /assinatura/)
  const path = Buffer.from(JSON.stringify({ ...release, file: "..\\evil.exe" }))
  assert.throws(() => openRelease(path, signed(path), publicKey))
})

test("a version is signed on a computer without a database", t => {
  const folder = mkdtempSync(join(tmpdir(), "primos-sign-"))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
  const { n, e } = publicKey.export({ format: "jwk" }), base64 = (part = "") => Buffer.from(part, "base64url").toString("base64")
  const setup = join(folder, "Primos-Setup-1.2.3.exe"), key = join(folder, "key.xml"), notes = join(folder, "notes.txt")
  writeFileSync(setup, "setup")
  writeFileSync(notes, "Novidades\n")
  writeFileSync(key, `<RSAKeyValue><Modulus>${base64(n)}</Modulus><Exponent>${base64(e)}</Exponent></RSAKeyValue>`)
  // Empty and not missing, or app/.env of this computer would fill it in and hide what the build server lacks.
  execFileSync(process.execPath, [join(import.meta.dirname, "..", "scripts", "release.ts"), setup, notes],
    { env: { ...process.env, DATABASE_URL: "", PRIMOS_RELEASE_KEY: key, RELEASE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }) as string }, stdio: "pipe", windowsHide: true })
  const release = openRelease(readFileSync(join(folder, "latest.json")), readFileSync(join(folder, "latest.sig"), "utf8"), publicKey)
  assert.deepEqual([release.version, release.notes, release.size], ["1.2.3", "Novidades", 5])
})

/** GitHub's part, with a connection that may drop. */
async function serve(t: TestContext, bytes: () => Buffer, options: { cut?: (n: number) => number | undefined; ranges?: boolean; status?: (n: number) => number } = {}) {
  const asked: string[] = []
  const server = createServer((request, response) => {
    asked.push(request.headers.range ?? "all")
    const status = options.status?.(asked.length) ?? 200
    if (status !== 200) return void response.writeHead(status).end()
    const range = options.ranges === false ? null : /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "")
    const body = range ? bytes().subarray(Number(range[1]), range[2] ? Number(range[2]) + 1 : undefined) : bytes(), cut = options.cut?.(asked.length)
    response.writeHead(range ? 206 : 200, { "content-length": body.length })
    if (cut === undefined) return void response.end(body)
    response.write(body.subarray(0, cut), () => setTimeout(() => response.destroy(), 30))
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, asked }
}
const temporary = (t: TestContext) => {
  const folder = mkdtempSync(join(tmpdir(), "primos baixa "))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

test("a dropped download of the setup goes on from what arrived", async t => {
  const setup = randomBytes(300_000), target = join(temporary(t), "x.part"), seen: number[] = []
  const site = await serve(t, () => setup, { cut: n => n < 3 ? 100_000 : undefined })
  await downloadFile(site.url, target, setup.length, received => { seen.push(received) })
  assert.ok(readFileSync(target).equals(setup))
  assert.deepEqual(site.asked, ["all", "bytes=100000-", "bytes=200000-"])
  assert.equal(seen.at(-1), setup.length)
  // Left by an earlier try, against a server that only sends everything.
  truncateSync(target, 1000)
  const whole = await serve(t, () => setup, { ranges: false })
  await downloadFile(whole.url, target, setup.length, () => {})
  assert.ok(readFileSync(target).equals(setup))
})

test("no internet ends as such, and a missing or wrong file at once", async t => {
  const target = join(temporary(t), "x.part"), setup = randomBytes(1000)
  const down = await serve(t, () => setup, { status: () => 503 })
  await assert.rejects(downloadFile(down.url, target, 1000, () => {}), Offline)
  assert.equal(down.asked.length, 4)
  const gone = await serve(t, () => setup, { status: () => 404 })
  await assert.rejects(downloadFile(gone.url, target, 1000, () => {}), /status 404/)
  assert.equal(gone.asked.length, 1)
  const larger = await serve(t, () => randomBytes(2000))
  await assert.rejects(downloadFile(larger.url, target, 1000, () => {}), /larger/)
})

test("pieces already saved are not asked for again, and damaged ones are", async t => {
  const contents = Array.from({ length: 3 }, () => randomBytes(300_000)), files: PackedFile[] = [], parts: Buffer[] = []
  let offset = 0
  for (const content of contents) {
    const packed = brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: 0 } })
    files.push({ path: "app/" + files.length, sha256: createHash("sha256").update(content).digest("hex"), size: content.length, offset, packed: packed.length })
    // Too far apart to be read together.
    parts.push(packed, Buffer.alloc(300_000))
    offset += packed.length + 300_000
  }
  const pack = Buffer.concat(parts), pieces = missingPieces(files, []), folder = temporary(t)
  assert.equal(pieces.length, 3)
  let cut = 50_000 as number | undefined
  const site = await serve(t, () => pack, { cut: () => { const now = cut; cut = undefined; return now } })
  let progress = 0
  await downloadPieces(site.url, pieces, folder, bytes => { progress += bytes })
  assert.equal(site.asked.length, 4)
  assert.equal(progress, piecesSize(pieces))
  writeFileSync(join(folder, files[1].sha256), "damaged")
  writeFileSync(join(folder, "from another release"), "")
  site.asked.length = 0
  await downloadPieces(site.url, pieces, folder, () => {})
  assert.deepEqual(site.asked, [`bytes=${pieces[1].start}-${pieces[1].end - 1}`])
  assert.deepEqual(readdirSync(folder).sort(), files.map(file => file.sha256).sort())
  for (const [i, file] of files.entries()) assert.ok(readFileSync(join(folder, file.sha256)).equals(contents[i]))
})

test("the newer of the helper's result and the noted attempt is told", () => {
  const helper = { from: "1.0.0", to: "1.1.0", at: "2026-12-31T10:00:05Z", outcome: "returned" as const, cause: "start" as const, kept: false, problem: "x" }
  const attempt = { at: "2026-12-31T10:00:05.900Z", to: "1.1.0", from: "1.0.0", state: "installing" as const, cause: "" as const, problem: "", returned: "" }
  assert.equal(latestResult(helper, attempt, false), helper, "the helper counts in whole seconds")
  const later = { ...attempt, at: "2026-12-31T11:00:00.000Z" }
  assert.equal(latestResult(helper, later, true), helper, "still working")
  assert.deepEqual([latestResult(helper, later, false)?.outcome, latestResult(helper, later, false)?.cause], ["failed", "interrupted"])
  assert.equal(latestResult(null, { ...later, state: "ended", cause: "space", problem: "y" }, false)?.cause, "space")
  assert.equal(latestResult(null, { ...later, state: "waiting" }, false), null, "nothing went wrong")
})

test("every cause says why, whether the data is safe and what to do", () => {
  for (const cause of updateCauses) for (const outcome of ["returned", "failed", "closed"] as const) {
    const { title, why, data, next } = explainUpdate({ from: "1.0.0", to: "1.1.0", at: "", outcome, cause, kept: false })
    for (const text of [title, why, data, next]) assert.ok(text.length > 10, cause)
    assert.match(data, /Pedidos e pagamentos/)
  }
  assert.match(explainUpdate({ from: "1.0.0", to: "1.1.0", at: "", outcome: "returned", cause: "start", kept: true }).data, /registrado depois está guardado/)
})

test("a version waits only while it is the one being tried", () => {
  const own = "C:\\Program Files\\Primos\\versions\\1.1.0", steps = (...lines: string[]) => ["C:\\Program Files\\Primos\\versions\\1.0.0", ...lines, ""].join("\n")
  assert.equal(onTrial(steps("copying", "trying"), own), true)
  assert.equal(onTrial(steps("copying"), own), false)
  assert.equal(onTrial(steps("copying", "trying", "opened", "trying"), own), false)
  assert.equal(onTrial(steps("copying", "trying", "returning"), own), false)
  assert.equal(onTrial(steps("copying", "trying"), "c:\\program files\\primos\\versions\\1.0.0"), false, "the previous version")
  assert.equal(onTrial(steps("copying") + "tryi", own), false, "half a line")
})
