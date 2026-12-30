import assert from "node:assert/strict"
import test from "node:test"
import { answerProblem, limits, menuWords, onMenu, readyAsk, samePhrase, type Ready } from "../src/whatsapp/answers.ts"

const parking: Ready = { id: "1", title: "Estacionamento", phrases: ["estacionamento", "vaga", "parar o carro", "estacionar"], text: "Temos vagas na rua ao lado." }
const booking: Ready = { id: "2", title: "Reserva", phrases: ["reserva", "reservar mesa"], text: "Não fazemos reserva." }
const pets: Ready = { id: "3", title: "Animais", phrases: ["cachorro", "pet"], text: "Pode trazer o seu pet." }
const all = [parking, booking, pets], ids = (text: string, asked = false) => readyAsk(text, all, asked)?.found.map(a => a.id).join() ?? null

test("a question is recognised in the ways customers ask it", () => {
  for (const text of ["Tem estacionamento?", "oi, boa noite! vocês têm estacionamento aí?", "tem vagas", "Onde posso parar o carro?", "estacionamento", "quanto custa o estacionamento?", "Tem onde estacionar perto da loja?".replace("perto da ", "na ")]) assert.equal(ids(text), "1", text)
  for (const text of ["vcs fazem reserva?", "queria reservar uma mesa pra 10 pessoas hoje", "posso fazer uma reserva para sábado às 20h?"]) assert.equal(ids(text), "2", text)
})

test("anything it does not fully understand is left to be read as always", () => {
  for (const text of ["não quero reserva", "reserva um x-tudo pra mim", "cachorro quente", "tem cachorro quente?", "moro na rua do estacionamento", "o carro do entregador não chegou", "quero 2 x-tudo", "sim", "10", "hoje", "tem?", ""]) assert.equal(ids(text), null, text)
})

test("beside an order only the question is taken out", () => {
  assert.deepEqual(readyAsk("Quero um x-tudo pra retirar. Tem estacionamento?", all), { found: [parking], rest: "Quero um x-tudo pra retirar." })
  assert.deepEqual(readyAsk("oi\ntem estacionamento?\num x-tudo", all), { found: [parking], rest: "um x-tudo" })
  assert.deepEqual(readyAsk("Tem estacionamento e aceita reserva?", all), { found: [parking, booking], rest: "" })
  assert.equal(readyAsk("quero um x-tudo e tem estacionamento", all), null)
})

test("while something is being asked, a lone word is an answer to it", () => {
  assert.equal(ids("reserva", true), null); assert.equal(ids("tem estacionamento?", true), "1")
})

test("two answers for the same words give none, and the longer phrase wins", () => {
  const twin = { ...parking, id: "9" }, detailed = { ...parking, id: "8", phrases: ["estacionamento moto"] }
  assert.equal(readyAsk("tem estacionamento?", [parking, twin]), null)
  assert.deepEqual(readyAsk("tem estacionamento pra moto?", [parking, detailed])!.found, [detailed])
})

test("words of the menu are not a question by themselves", () => {
  const menu = menuWords([{ name: "Cachorro quente", category: "Lanches", removable: ["Milho"], extras: [{ label: "Bacon" }], groups: [{ options: [{ label: "Calabresa" }] }] }])
  for (const phrase of ["cachorro", "bacon", "tem milho", "calabresa"]) assert.ok(onMenu(phrase, menu), phrase)
  for (const phrase of ["cachorro grande", "estacionamento"]) assert.ok(!onMenu(phrase, menu), phrase)
  assert.ok(samePhrase("Reservar mesa", "reservar uma mesa")); assert.ok(!samePhrase("reserva", "reservar mesa"))
})

test("an answer follows the rules of the other messages", () => {
  const of = (change: Partial<Ready>) => answerProblem({ ...parking, ...change })?.field ?? null
  assert.equal(of({}), null); assert.equal(of({ phrases: ["wi-fi"] }), null); assert.equal(of({ text: "a".repeat(limits.text) }), null)
  assert.equal(of({ title: " " }), "title"); assert.equal(of({ phrases: [] }), "phrases"); assert.equal(of({ phrases: ["vocês têm"] }), "phrases"); assert.equal(of({ phrases: ["domingo"] }), "phrases")
  for (const text of ["", "Custa R$ 10", "Sim. Quer reservar?", "Oi {nome}", "a".repeat(limits.text + 1), "a".repeat(400) + " R$ 5"]) assert.equal(of({ text }), "text", text.slice(0, 20))
})
