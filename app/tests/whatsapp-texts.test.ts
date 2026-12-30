import assert from "node:assert/strict"
import test from "node:test"
import { editable, editableKeys, fill, textMax, textProblem } from "../src/whatsapp/messages.ts"

test("every original follows the rules asked of the team", () => {
  for (const key of editableKeys) { assert.equal(textProblem(key, editable[key].text), "", key); assert.doesNotMatch(fill(editable[key].text, editable[key].parts), /[{}]/, key) }
})

test("a text keeps its parts and nothing the agent would misread", () => {
  assert.equal(textProblem("ready", "Oba! O #{numero} já pode ser retirado."), "")
  assert.match(textProblem("ready", "Seu pedido está pronto!"), /Mantenha \{numero\}/)
  assert.match(textProblem("ready", "O {numero} de {nome} está pronto"), /Use chaves só em \{numero\}/)
  assert.match(textProblem("greeting", "Oi, {nome}!"), /Retire as chaves/)
  assert.match(textProblem("greeting", "Oi! Hoje o X-Tudo sai por R$ 10"), /preços/)
  assert.match(textProblem("greeting", "Oi · tudo bem?"), /vírgula/)
  for (const text of ["Confira o seu pedido: ok", 'Não encontrei "isso" no cardápio', "O que você vai querer? Escreva os itens e as quantidades."]) assert.match(textProblem("greeting", text), /outra mensagem/)
  assert.match(textProblem("greeting", "a".repeat(textMax + 1)), /até 300/)
  assert.match(textProblem("greeting", "Oi\u0007"), /especiais/)
  assert.equal(textProblem("greeting", "Oi!\nO que vai ser?"), "")
  assert.match(textProblem("agentName", "Nina\nPrimos"), /especiais/)
  assert.match(textProblem("agentName", "N".repeat(41)), /até 40/)
})
