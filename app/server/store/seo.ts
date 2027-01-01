import { hoursOf } from "../../src/store/config.ts"
import { slug } from "../../src/store/slug.ts"
import type { StoreItem, StoreView } from "../../src/store/model.ts"
import { minimumCharge } from "../../src/recipes.ts"
import { storeView } from "./catalog.ts"
import type { Site } from "./public.ts"
import { liveConfig } from "./state.ts"

const escape = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
/** JSON inside a page: no "<" can end the element early. */
const embed = (value: object) => `<script type="application/ld+json">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`
/** Lowest price the product can be ordered for. */
export const priceFrom = (item: StoreItem) => item.base + item.groups.reduce((sum, g) => sum + minimumCharge(g), 0)
const indexable = async () => (await liveConfig())?.config.indexed === true
const privatePages = /^\/(pedido|finalizar|carrinho|conta|mesa|montar)(\/|$)/
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

/** Title, description and sharing data of one address. Only pages of the published menu can be indexed. */
export async function headOf(path: string, site: Site) {
  const view = await storeView(), bar = view ? `<meta name="theme-color" content="${escape(view.color)}">\n` : "", plain = (title: string, found = true) => ({ found, indexed: false, html: `<title>${escape(title)}</title>\n${bar}<meta name="robots" content="noindex, nofollow">` })
  if (!view) return plain("Loja online")
  if (privatePages.test(path)) return plain(view.name)
  const product = /^\/p\/([\w-]+)$/.exec(path), category = /^\/c\/([\w-]+)$/.exec(path)
  const item = product && view.items.find(i => !i.inside && i.id === product[1]), group = category && view.categories.find(c => slug(c.name) === category[1])
  if ((product && !item) || (category && !group)) return plain(view.name, false)
  if (path !== "/" && !product && !category && path !== "/sobre") return plain(view.name, false)
  const title = item ? item.name + " · " + view.name : group ? group.name + " · " + view.name : view.name, description = (item?.description || (group && "description" in group && group.description) || view.description || `Cardápio de ${view.name}. Peça pela internet.`).slice(0, 200)
  const picture = item?.pictures?.[0] ?? (group && "picture" in group ? group.picture : undefined) ?? view.cover, indexed = site.secure && await indexable(), address = site.origin + path
  const tags = [`<title>${escape(title)}</title>`, `<meta name="description" content="${escape(description)}">`, `<link rel="canonical" href="${escape(address)}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:locale" content="pt_BR">`, `<meta property="og:site_name" content="${escape(view.name)}">`, `<meta property="og:title" content="${escape(title)}">`, `<meta property="og:description" content="${escape(description)}">`, `<meta property="og:url" content="${escape(address)}">`,
    ...(picture ? [`<meta property="og:image" content="${escape(site.origin + "/api/store/images/" + picture.id + "?w=1280")}">`, `<meta property="og:image:alt" content="${escape(picture.alt)}">`] : []),
    ...(indexed ? [] : [`<meta name="robots" content="noindex, nofollow">`]), embed(item ? productData(view, item, site) : await restaurantData(view, site))]
  return { found: true, indexed, html: bar + tags.join("\n") }
}
const productData = (view: StoreView, item: StoreItem, site: Site) => ({ "@context": "https://schema.org", "@type": "MenuItem", name: item.name, ...(item.description ? { description: item.description } : {}), ...(item.pictures?.length ? { image: site.origin + "/api/store/images/" + item.pictures[0].id + "?w=1280" } : {}),
  offers: { "@type": "Offer", price: priceFrom(item).toFixed(2), priceCurrency: "BRL", availability: "https://schema.org/" + (item.stockOut || item.availability !== "active" ? "OutOfStock" : "InStock"), url: site.origin + "/p/" + item.id, seller: { "@type": "Restaurant", name: view.name } } })
/** Only what the owner filled in. An unknown fact is left out, never guessed. */
async function restaurantData(view: StoreView, site: Site) {
  const config = (await liveConfig())!.config, hours = hoursOf(config, "pickup").periods
  return { "@context": "https://schema.org", "@type": "Restaurant", name: view.name, url: site.origin + "/", ...(view.description ? { description: view.description } : {}), ...(view.phone ? { telephone: view.phone } : {}), ...(view.address ? { address: { "@type": "PostalAddress", streetAddress: view.address, addressCountry: "BR" } } : {}),
    ...(view.cover ? { image: site.origin + "/api/store/images/" + view.cover.id + "?w=1280" } : {}), ...(hours.length ? { openingHoursSpecification: hours.map(p => ({ "@type": "OpeningHoursSpecification", dayOfWeek: p.days.map(d => "https://schema.org/" + days[d - 1]), opens: p.from, closes: p.to })) } : {}),
    hasMenu: { "@type": "Menu", hasMenuSection: view.categories.map(c => ({ "@type": "MenuSection", name: c.name, url: site.origin + "/c/" + slug(c.name) })) } }
}
export async function robots(site: Site) {
  return site.secure && await indexable() ? `User-agent: *\nDisallow: /api/\nAllow: /api/store/images/\nDisallow: /pedido\nDisallow: /finalizar\nDisallow: /carrinho\nDisallow: /conta\nDisallow: /mesa\nDisallow: /montar\nSitemap: ${site.origin}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n"
}
export async function sitemap(site: Site) {
  const view = await storeView()
  if (!view || !site.secure || !await indexable()) return null
  const paths = ["/", ...view.categories.map(c => "/c/" + slug(c.name)), ...view.items.filter(i => !i.inside).map(i => "/p/" + i.id)]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(p => `<url><loc>${escape(site.origin + p)}</loc></url>`).join("")}</urlset>`
}
export async function manifest() {
  const view = await storeView(), logo = view?.logo
  return JSON.stringify({ name: view?.name ?? "Loja online", short_name: (view?.name ?? "Loja").slice(0, 14), lang: "pt-BR", id: "/", start_url: "/", scope: "/", display: "standalone", background_color: "#ffffff", theme_color: view?.color ?? "#bb351d",
    icons: [{ src: "/loja/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/loja/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android fills its icon shape with this one, so it would win over the restaurant's own logo.
      ...(logo ? [{ src: "/api/store/images/" + logo.id + "?w=640", sizes: "any" }] : [{ src: "/loja/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }])] })
}
