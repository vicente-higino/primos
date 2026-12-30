import type { MenuItem, Option, Portion } from "../src/catalog.ts"
import { channelItems } from "../src/channelPrices.ts"
import { available } from "../src/recipes.ts"
import type { Terminal } from "../src/terminals.ts"

// Dedicated devices can only narrow the signed-in employee's permissions.
export function terminalAllows(terminal: Terminal, method: string | undefined, path: string) {
  if (method === "GET" && ["/api/events", "/api/queue", "/api/menu"].includes(path)) return true
  if (method === "POST" && path === "/api/orders") return true
  // Its own quote: prices and offer names only, never customers, coupons or balances. The rest is its menu and payments.
  if (terminal === "Kiosk") return (method === "POST" && (path === "/api/crm/totem" || path === "/api/totem/payments" || /^\/api\/totem\/payments\/[^/]+\/cancel$/.test(path)))
    || (method === "GET" && (path === "/api/totem" || path === "/api/totem/orders" || /^\/api\/totem\/(images|payments)\/[^/]+$/.test(path)))
  if (method === "POST" && path === "/api/session/renew") return true
  if (method === "POST" && path === "/api/password") return true
  if (method === "POST" && path === "/api/addresses") return true
  if (method === "POST" && path === "/api/customers") return true
  // Earlier orders of the customer being served, to repeat one.
  if (method === "GET" && /^\/api\/customers\/\d+\/orders$/.test(path)) return true
  if (method === "POST" && path === "/api/corrections") return true
  if (method === "GET" && path === "/api/approvers") return true
  // Where the Pix is looked for: what to do when it did not come.
  if (method === "POST" && path === "/api/online/charge-later") return true
  // Prices with offers and balances, for the order being keyed in or corrected there.
  if (method === "POST" && (path === "/api/crm/quote" || path === "/api/crm/preview-edit" || path === "/api/crm/suggestions/avoid")) return true
  // Pedidos: the queue, past days and the search. The routes keep the Delivery screen to delivery orders.
  if (method === "GET" && (path === "/api/orders" || path === "/api/orders/history")) return true
  if (method === "POST" && path === "/api/orders/search") return true
  if (method === "GET" && /^\/api\/cash\/requests\/[^/]+$/.test(path)) return true
  if (method === "GET" && path === "/api/drafts") return true
  if (method === "GET" && (path === "/api/menu/frequent" || path === "/api/crm/suggestions")) return true
  if ((method === "PUT" || method === "DELETE") && /^\/api\/drafts\/[^/]+$/.test(path)) return true
  if (method === "POST" && /^\/api\/drafts\/[^/]+\/open$/.test(path)) return true
  // Delivery also receives payments; the /api/cash route refuses opening, closing and corrections there.
  if (method === "GET" && path === "/api/cash/machine-modes") return true
  if ((method === "GET" || method === "POST") && path === "/api/cash/machines") return true
  if (method === "POST" && /^\/api\/cash\/machines\/[^/]+$/.test(path)) return true
  if (method === "POST" && path === "/api/slips") return true
  // Pronto in a kitchen without screens, only for deliveries. The route refuses any other step on this screen.
  if (terminal === "Delivery" && method === "PATCH" && /^\/api\/orders\/[^/]+\/status$/.test(path)) return true
  if (terminal === "Delivery") return (method === "POST" && (path === "/api/delivery" || path === "/api/cash"))
    || (method === "GET" && (path === "/api/delivery/logins" || /^\/api\/credit\/\d+\/available$/.test(path)))
  // Handing over a paid counter order. changeOrder refuses any other step here, and deliveries.
  if (method === "PATCH" && /^\/api\/orders\/[^/]+\/status$/.test(path)) return true
  return (method === "GET" && (path === "/api/cash/history" || /^\/api\/credit(\/\d+(\/available)?)?$/.test(path) || /^\/api\/cash\/receipts\/\d+\/items$/.test(path)))
    || (method === "POST" && (path === "/api/cash" || path === "/api/courtesies" || path === "/api/crm/orders")) || (method === "GET" && /^\/api\/crm\/orders\/[^/]+$/.test(path))
}

// Provide ingredient names for customization without publishing stock quantities,
// internal routes, preparation times or other channels' prices.
export function kioskMenu(items: MenuItem[]): MenuItem[] {
  const ingredient = ({ name }: Portion): Portion => ({ name, amount: 1, unit: "un", station: "Packing" })
  const option = ({ id, label, price, parts, stockOut }: Option): Option => ({ id, label, price, ...(stockOut ? { stockOut } : {}), parts: parts.map(ingredient) })
  return channelItems(items.filter(item => available(item, items)), "Kiosk").map(item => ({
    id: item.id, name: item.name, category: item.category, availability: "active",
    base: item.base, prices: {}, minutes: null, station: "Packing",
    parts: item.parts.map(ingredient), removable: item.removable, limit: item.limit, ...(item.missing ? { missing: item.missing } : {}), ...(item.packagingOut ? { packagingOut: true } : {}),
    extras: item.extras.map(option), components: item.components, halfExtras: item.halfExtras,
    groups: item.groups.map(group => ({ ...group, options: group.options.map(option) })),
  }))
}
