// Creates the key pair that signs updates. Usage: npm run release:key (once, by the owner)
// The private half stays in data/, outside Git. Whoever holds it can install programs on every Primos PC.
import { generateKeyPairSync } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { appDirectory, dataDirectory } from "../server/paths.ts"

const secret = join(dataDirectory, "release-key.pem"), shared = join(appDirectory, "installer", "release-key.xml")
if (existsSync(secret) || existsSync(shared)) throw new Error("A chave já existe. Trocá-la impede os computadores instalados de receber atualizações.")
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 3072 })
const { n, e } = publicKey.export({ format: "jwk" })
const base64 = (part = "") => Buffer.from(part, "base64url").toString("base64")
mkdirSync(dataDirectory, { recursive: true })
writeFileSync(secret, privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 })
writeFileSync(shared, `<RSAKeyValue><Modulus>${base64(n)}</Modulus><Exponent>${base64(e)}</Exponent></RSAKeyValue>\n`, { flag: "wx" })
console.log(`Chave privada: ${secret}\nGuarde uma cópia fora deste computador. Não a envie ao Git.\nChave pública: ${shared}`)
