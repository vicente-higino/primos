import assert from "node:assert/strict"
import test from "node:test"
import { serviceState, settingFields, settingGroups, type SettingsView } from "../src/settings.ts"

const off = { phase: "off", origin: null, problem: "" } as const
const view = (fields: SettingsView["fields"] = {}, more: Partial<SettingsView> = {}): SettingsView =>
  ({ local: true, fields, network: { ...off, lan: null, ways: [], expiresAt: null }, remote: false, tunnel: off, managerTunnel: off, storeTunnel: off, storeCopy: { phase: "off", problem: "", at: null }, ...more })
const saved = { state: "saved" } as const

test("every setting is on exactly one page", () => {
  assert.deepEqual(settingGroups.flatMap(g => g.fields).sort(), Object.keys(settingFields).sort())
})

test("a service is ready only with everything it needs", () => {
  assert.deepEqual(serviceState("email", view()), { text: "Não configurado" })
  assert.deepEqual(serviceState("email", view({ RESEND_API_KEY: saved })), { text: "Incompleto", warn: true })
  assert.deepEqual(serviceState("email", view({ RESEND_API_KEY: saved, STORE_EMAIL_FROM: saved })), { text: "Configurado" })
  assert.deepEqual(serviceState("email", view({ RESEND_API_KEY: { state: "unreadable" }, STORE_EMAIL_FROM: saved })), { text: "Informe novamente", warn: true })
  // A limit alone sets nothing up.
  assert.deepEqual(serviceState("google", view({ GOOGLE_GEOCODER_DAILY_LIMIT: saved })), { text: "Não configurado" })
})

test("the Cloudflare token has a page of its own, and each address answers for itself", () => {
  assert.deepEqual(settingGroups.find(g => g.id === "cloudflare")!.fields, ["CLOUDFLARE_TOKEN"])
  assert.equal(serviceState("cloudflare", view()).text, "Não configurado")
  assert.equal(serviceState("cloudflare", view({ CLOUDFLARE_TOKEN: saved })).text, "Configurado")
  // Who uses the token only for the couriers did not leave the screens' address half done.
  assert.deepEqual(serviceState("network", view({ CLOUDFLARE_TOKEN: saved })), { text: "Não configurado" })
  assert.deepEqual(serviceState("cloudflare", view({ CLOUDFLARE_TOKEN: { state: "unreadable" } })), { text: "Informe novamente", warn: true })
})

test("addresses say whether they answer, not only that they are saved", () => {
  const on = { STORE_LISTENER: { ...saved, value: "on" } }
  assert.equal(serviceState("store", view()).text, "Desligada")
  assert.equal(serviceState("store", view(on)).text, "Ligada neste computador")
  assert.equal(serviceState("store", view(on, { storeTunnel: { phase: "working", origin: null, problem: "" } })).text, "Conectando…")
  assert.equal(serviceState("store", view(on, { storeTunnel: { phase: "ready", origin: "https://pedidos.exemplo.com.br", problem: "" } })).text, "Funcionando")
  assert.deepEqual(serviceState("store", view(on, { storeTunnel: { phase: "ready", origin: "https://pedidos.exemplo.com.br", problem: "" }, storeCopy: { phase: "failed", problem: "Falhou", at: null } })), { text: "Com problema", warn: true })
  // One that still answers but could not renew needs attention too.
  assert.deepEqual(serviceState("couriers", view({}, { tunnel: { phase: "ready", origin: "https://entregas.exemplo.com.br", problem: "Falhou" } })), { text: "Com problema", warn: true })
})
