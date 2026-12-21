import assert from "node:assert/strict"
import { generateKeyPairSync, sign } from "node:crypto"
import test from "node:test"
import { newer } from "../src/updates.ts"
import { openRelease } from "../server/updates.ts"

test("versions compare by number", () => {
  assert.ok(newer("0.10.0", "0.9.9"))
  assert.ok(newer("1.0.0", "0.99.99"))
  assert.ok(!newer("0.3.0", "0.3.0"))
  assert.ok(!newer("0.2.9", "0.3.0"))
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
