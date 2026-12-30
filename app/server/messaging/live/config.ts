import { connectedFields, settingField, settingGroups, type SettingName } from "../../../src/settings.ts"
import { settingValues } from "../../settings.ts"
import type { LiveKeys } from "./events.ts"
import { loadTexts } from "./texts.ts"

type Values = Partial<Record<SettingName, string>>
export type LiveConfig = LiveKeys & {
  mode: "review" | "on"; sendKey: string; modelKey: string; askConsent: boolean
  budgetMicroUsd: number; dailySends: number
}
const group = settingGroups.find(g => g.id === "whatsapp-live")!
const secrets = ["WA_LIVE_WEBHOOK_SECRET", "WA_LIVE_SEND_KEY", "WA_LIVE_OPENAI_KEY"] as const
/** Credentials of the personal test. One leaked or revoked there must never touch the customers. */
const testSecrets = ["ACTION_WEBHOOK_SECRET", "WA_RELAY_KEY", "WA_RELAY_TOKEN", "ACTION_REPLY_KEY", "ACTION_CONNECT_KEY", "WA_OPENAI_KEY"] as const

/** The agent's own credentials, and those it must not share. */
export const ownKeys = (values: Values) => ({ own: secrets.flatMap(name => values[name] || []), test: testSecrets.flatMap(name => values[name] || []) })
/** Whether this credential is also used somewhere else. */
export const sharedKey = (values: Values, name: typeof secrets[number]) => { const { own, test } = ownKeys(values); return test.includes(values[name]!) || own.filter(value => value === values[name]).length > 1 }

/** What stops the agent from being turned on, or null. */
export function liveProblem(values: Values): string | null {
  const wrong = group.needs.find(name => !values[name] || !settingField(name).pattern.test(values[name]!))
  if (wrong && connectedFields.includes(wrong)) return "Falta conectar a conta da Action Connect."
  if (wrong) return "Falta preencher: " + settingField(wrong).label + "."
  const { own, test } = ownKeys(values)
  if (new Set(own).size < own.length) return "Cada chave e segredo precisa ser diferente dos outros."
  if (test.some(value => own.includes(value))) return "Use chaves diferentes das do teste de conexão."
  return null
}

export const phonesOf = (value: string) => value === "todos" ? null : new Set(value.split(",").map(p => p.trim()))
const setting = (values: Values, name: SettingName) => values[name] ?? settingField(name).initial ?? ""
export const keepDays = (values: Values) => Number(setting(values, "WA_LIVE_KEEP_DAYS")) || 30

/** Null while off or incomplete. Read before each step, so turning it off or changing a key takes effect at once. */
export function liveConfig(values: Values): LiveConfig | null {
  const mode = setting(values, "WA_LIVE_MODE")
  if ((mode !== "review" && mode !== "on") || liveProblem(values)) return null
  const value = (name: SettingName) => values[name]!
  return {
    mode, profile: value("WA_LIVE_PROFILE"), account: value("WA_LIVE_ACCOUNT"), phones: phonesOf(value("WA_LIVE_PHONES")),
    secret: value("WA_LIVE_WEBHOOK_SECRET"), sendKey: value("WA_LIVE_SEND_KEY"), modelKey: value("WA_LIVE_OPENAI_KEY"),
    // Anything but an explicit choice asks.
    askConsent: setting(values, "WA_LIVE_CONSENT") !== "notice",
    // An unreadable limit is empty, and allows nothing.
    budgetMicroUsd: Math.round((Number(setting(values, "WA_LIVE_BUDGET_USD").replace(",", ".")) || 0) * 1_000_000),
    dailySends: Number(setting(values, "WA_LIVE_DAILY_SENDS")) || 0,
  }
}
/** Also what the team wrote for the agent to say, so both always hold from the same step on. */
export const readConfig = async () => { await loadTexts(); return liveConfig(await settingValues()) }
