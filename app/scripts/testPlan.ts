// What `npm test` runs, and which part of it a change needs. scripts/test.ts runs the plan.
import { readdirSync } from "node:fs"
import { join } from "node:path"

export type Suite = {
  /** Such as "payments", "live:roles", "store:email", "script:maps", "fixtures", "unit" or "package". */
  name: string
  /** Seconds measured on 2026-12-23 with other tests at the same time. Longer ones start first. */
  seconds: number
}
/** Read the clock, so nothing else may run beside them. */
export const alone = ["crm-performance", "financial-performance", "store-performance"]
/** Need the built Windows package. */
export const packaged = ["package", "package-recovery", "update-recovery"]
/** Each scenario needs an empty database of its own. */
export const separate = ["couriers"]
/** Left out: whatsapp-eval asks a paid service, and the drill of the installer needs an administrator. */
export const never = ["whatsapp-eval"]

const measured: Record<string, number> = {
  "update-recovery": 280, "package-recovery": 190, package: 125, "crm-simulation": 108, "financial-simulation": 89, data: 75, "store-simulation": 65, partial: 64,
  "crm-performance": 58, network: 54, "crm-access": 32, shift: 32, "financial-access": 29, "print-agent": 28, health: 23, "financial-performance": 21, "crm-loyalty": 21, "crm-people": 21,
  "store-email": 21, http: 21, "store-tunnel": 20, "crm-orders": 19, halves: 18, tunnel: 18, access: 17, approval: 17, "crm-review": 17, links: 17, "menu-sheet": 17, "financial-backup": 17,
  fixtures: 43, "script:ingredients": 37, "script:maps": 32, "script:quantities": 26, "script:editing": 24, "script:group-board": 22, "script:area-points": 21,
  "live:access": 10, "live:benefits": 13, "live:combinations": 14, "live:courier-offline": 38, "live:crm-forms": 6, "live:crm-sizes": 11, "live:customers-crm": 13, "live:data": 39, "live:drafts": 41,
  "live:financeiro": 29, "live:health": 33, "live:ifood": 10, "live:interface": 8, "live:keyboard": 9, "live:loading": 7, "live:messaging": 36, "live:order-entry": 12, "live:payment-methods": 14,
  "live:printers": 13, "live:promotions": 13, "live:roles": 49, "live:settings": 15, "store:customer": 26, "store:sizes": 17, "store:email": 11, "store:staff": 9,
}
const guess = (name: string) => measured[name] ?? (name.startsWith("live:") || name.startsWith("store:") ? 5 : name.startsWith("script:") ? 18 : 10)

/** Every suite there is, read from the folders, so a new file is never forgotten. */
export function suites(app: string): Suite[] {
  const names = (folder: string, end: string) => readdirSync(join(app, folder)).filter(file => file.endsWith(end)).map(file => file.slice(0, -end.length))
  return ["unit", "fixtures", "shift",
    ...names("tests", ".integration.ts").filter(name => !never.includes(name)),
    ...names("tests", ".browser.ts").map(name => "script:" + name),
    ...names("tests/live", ".spec.ts").filter(name => name !== "shift").map(name => "live:" + name),
    ...names("tests/store", ".spec.ts").map(name => "store:" + name),
  ].map(name => ({ name, seconds: guess(name) })).sort((a, b) => b.seconds - a.seconds)
}

/** Shares suites among a few servers so each has about the same work. */
export function share(list: Suite[], parts: number): Suite[][] {
  const bins = Array.from({ length: Math.min(parts, list.length) }, () => ({ seconds: 0, list: [] as Suite[] }))
  for (const suite of list.toSorted((a, b) => b.seconds - a.seconds)) {
    const bin = bins.reduce((least, each) => each.seconds < least.seconds ? each : least)
    bin.list.push(suite)
    bin.seconds += suite.seconds
  }
  return bins.map(bin => bin.list)
}

/**
 * Areas that stand on their own. A file outside them, or in the shared core (orders, money, login, the database), needs
 * everything: a wrong guess here would hide a defect, so add an area only when nothing else depends on it.
 */
const areas: { files: RegExp; suites: RegExp }[] = [
  { files: /^(docs\/|[^/]*\.md$|app\/(README|server\/http\/README)\.md$|\.claude\/|\.github\/|\.gitignore$)/, suites: /^$/ },
  { files: /^app\/tests\/[\w-]+\.test\.ts$/, suites: /^unit$/ },
  { files: /^app\/tests\/browser\//, suites: /^fixtures$/ },
  { files: /^app\/(installer\/|scripts\/(package|pack|release|release-key)\.ts$|server\/(launcher|service|updateFiles|updates)\.ts$|tests\/(updates-prepare\.ts|updates\.ps1|installer\.ps1|update-recovery\.cs)$)/,
    suites: /^(package|package-recovery|update-recovery|health|live:(data|health|loading))$/ },
  { files: /^app\/(src\/(updates\.ts|UpdatePanel\.tsx))$/, suites: /^(fixtures|update-recovery|live:(data|health|loading))$/ },
  // The online store's own pages. Its server side takes part in orders, so it is not here.
  { files: /^app\/store\//, suites: /^(store:.*|store-security)$/ },
  { files: /^app\/(server\/(maps|geocoder)\.ts|server\/http\/maps\.ts|src\/(AddressEditor|AreaManager|AreaOutline|AreaPicker|LocalMap|VectorMap)\.tsx|src\/(mapStyle|mapView)\.ts)$/,
    suites: /^(fixtures|areas|pins|hono|script:(maps|areas|area-points|entrances|customers|details)|remember|customers|store-orders|store-security|live:(order-entry|drafts|interface|entregas|couriers|courier-offline|delivery-payments|settings)|store:(customer|sizes))$/ },
  // server/printing itself takes part in orders and the Caixa.
  { files: /^app\/(agent\/|server\/http\/(printers|printAgents)\.ts$|src\/(PrintAgents|PrinterDestination|PrinterEditor|PrinterPanel)\.tsx$)/,
    suites: /^(fixtures|print-.*|stations|health|hono|shift|live:(printers|health|settings|loading))$/ },
  { files: /^app\/(server\/http\/ifood\.ts|src\/IfoodBoard\.tsx)$/, suites: /^(fixtures|ifood|hono|live:(ifood|loading))$/ },
  { files: /^app\/(server\/http\/(messaging|relay)\.ts|src\/(MessageAssist|AiDashboard)\.tsx)$/, suites: /^(messaging|relay|ai|guide|hono|live:(messaging|settings|loading|order-entry))$/ },
  { files: /^app\/(server\/(tunnel|tunnelEngine|network|cloudflare)\.ts|src\/network\.ts)$/, suites: /^(tunnel|store-(tunnel|security|email)|network|settings|hono|print-.*|package-recovery|live:(settings|loading))$/ },
  { files: /^app\/(server\/(backups|restore|partial|outside|copyData)\.ts|server\/http\/data\.ts|src\/(DataPanel\.tsx|backups\.ts))$/,
    suites: /^(data|partial|health|hono|financial-backup|crm-(access|people)|store-(email|pix|security)|package|package-recovery|update-recovery|live:(data|health|loading|settings))$/ },
  { files: /^app\/src\/TimesPanel\.tsx$/, suites: /^(times|live:(times|loading))$/ },
  { files: /^app\/(server\/forecast\.ts|src\/(forecast\.ts|BuySoon\.tsx))$/, suites: /^(fixtures|forecast|inventory|financial-purchases|script:inventory|live:(forecast|finance|financeiro|loading))$/ },
]

/** The names of the suites a change needs, or "all". Paths start at the repository's root. */
export function affected(files: string[], all: string[]): "all" | string[] {
  const chosen = new Set<string>()
  for (const file of files) {
    // A suite's own file, unless it is also a helper of others.
    const own = /^app\/tests\/(?:(live|store)\/)?([\w-]+)\.(integration|browser|spec)\.ts$/.exec(file)
    const name = own && (own[1] ? own[1] + ":" : own[3] === "browser" ? "script:" : "") + own[2]
    if (name === "live:shift") { chosen.add("shift"); continue }
    if (name && all.includes(name) && !(name === "couriers")) { chosen.add(name); continue }
    const found = areas.filter(area => area.files.test(file))
    if (!found.length) return "all"
    for (const area of found) for (const suite of all) if (area.suites.test(suite)) chosen.add(suite)
  }
  // Quick, and they read files that no rule here knows about.
  return files.length ? all.filter(suite => suite === "unit" || chosen.has(suite)) : []
}
export const areaRules = areas
