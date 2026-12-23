import assert from "node:assert/strict"
import test from "node:test"
import { crc16, pixCode, pixKey, pixProblem } from "../src/store/pix.ts"

test("the code follows the published layout and checksum", () => {
  assert.equal(crc16("123456789"), "29B1", "CRC-16/CCITT-FALSE check value")
  // The example of the Banco Central manual, which has no amount.
  assert.equal(crc16("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304"), "1D3D")
  const code = pixCode({ key: "+5521999998888", name: "Lanchonete São João & Irmãos Ltda", city: "Nova Iguaçu do Rio", cents: 4_590, reference: "ACD34" })
  // Read back field by field, as a bank does.
  const read = (text: string) => { const found: Record<string, string> = {}; for (let i = 0; i < text.length;) { const size = Number(text.slice(i + 2, i + 4)); found[text.slice(i, i + 2)] = text.slice(i + 4, i + 4 + size); i += 4 + size } return found }
  const all = read(code)
  assert.deepEqual(read(all["26"]), { "00": "br.gov.bcb.pix", "01": "+5521999998888" }); assert.equal(all["54"], "45.90"); assert.equal(all["53"], "986"); assert.equal(all["58"], "BR")
  assert.equal(all["59"], "Lanchonete Sao Joao Irmao"); assert.equal(all["60"], "Nova Iguacu do"); assert.deepEqual(read(all["62"]), { "05": "ACD34" })
  assert.equal(all["63"], crc16(code.slice(0, -4))); assert.match(code, /^[\x20-\x7e]+$/)
})

test("keys are recognized as the banks write them", () => {
  assert.deepEqual(pixKey("529.982.247-25"), { kind: "CPF", key: "52998224725" })
  assert.deepEqual(pixKey("11.222.333/0001-81"), { kind: "CNPJ", key: "11222333000181" })
  assert.deepEqual(pixKey("12.ABC.345/01DE-35"), { kind: "CNPJ", key: "12ABC34501DE35" }, "the CNPJ with letters")
  assert.deepEqual(pixKey("(21) 99999-8888"), { kind: "Celular", key: "+5521999998888" }); assert.deepEqual(pixKey("+55 21 99999-8888"), { kind: "Celular", key: "+5521999998888" })
  assert.deepEqual(pixKey("Caixa@Primos.example"), { kind: "E-mail", key: "caixa@primos.example" })
  assert.equal(pixKey("123E4567-E12B-12D1-A456-426655440000")?.kind, "Chave aleatória")
  for (const bad of ["", "529.982.247-26", "52998224726", "21999998888", "111.111.111-11", "11.222.333/0001-82", "2133330000", "a@b", "123e4567", "<script>"]) assert.equal(pixKey(bad), null, bad)
})

test("nothing is offered while something is missing", () => {
  const pix = { on: true, key: "529.982.247-25", name: "Primos", city: "Rio", method: "pix", minutes: 15 }, methods = [{ id: "pix", category: "pix" }, { id: "cash", category: "cash" }]
  assert.equal(pixProblem(pix, methods), ""); assert.match(pixProblem({ ...pix, key: "x" }, methods), /chave/); assert.match(pixProblem({ ...pix, name: "&" }, methods), /nome/); assert.match(pixProblem({ ...pix, method: "cash" }, methods), /forma/)
})
