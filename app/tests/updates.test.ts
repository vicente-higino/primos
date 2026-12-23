import assert from "node:assert/strict"
import { generateKeyPairSync, sign } from "node:crypto"
import test from "node:test"
import { newer } from "../src/updates.ts"
import { missingPieces, piecesSize, readList, writeList } from "../server/updateFiles.ts"
import { openRelease } from "../server/updates.ts"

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
