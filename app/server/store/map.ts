import { randomBytes } from "node:crypto"
import { home } from "../../src/store/model.ts"
import { settingFields } from "../../src/settings.ts"
import { settingValues } from "../settings.ts"

/*
 * The optional Google map of the online store (owner decision, 2026-12-23). Off without its own key in Gestão → Integrações.
 * That key reaches every customer's browser, so it is never the one of the address search. Google's script runs in a page
 * of its own, inside a frame: the checkout keeps its strict policy, and a failure there only brings back the local map.
 * The frame gets a position and nothing else about the order or the customer.
 */
let day = "", used = 0
const today = () => { const now = new Date().toISOString().slice(0, 10); if (now !== day) { day = now; used = 0 } return used }
async function access() {
  const { STORE_MAPS_KEY: key, STORE_MAPS_DAILY_LIMIT: limit = settingFields.STORE_MAPS_DAILY_LIMIT.initial } = await settingValues()
  return key && today() < Number(limit) ? key : null
}
export const googleMapOn = async () => !!await access()
/** Each page served counts as one paid load, whether or not the browser finishes it. */
export async function googleMapPage(allowed: boolean) {
  const key = allowed ? await access() : null, nonce = randomBytes(18).toString("base64")
  if (key) used++
  return { html: page(key, nonce), headers: {
    // Google's own list for its map, with a nonce: https://developers.google.com/maps/documentation/javascript/content-security-policy
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' blob:; style-src 'nonce-${nonce}' https://fonts.googleapis.com; img-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com data:; font-src https://fonts.gstatic.com; connect-src 'self' https://*.googleapis.com https://*.google.com https://*.gstatic.com data: blob:; frame-src https://*.google.com; worker-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
    "x-frame-options": "SAMEORIGIN",
    // Google checks which site uses the key. It learns the store's address, never the page.
    "referrer-policy": "strict-origin",
  } }
}
export const resetMapCount = () => { day = ""; used = 0 }

// Cloudflare's Rocket Loader rewrites scripts so that only its own, which this page refuses, can start them. It leaves alone
// a script from a file with this mark before its address. The key has only safe characters: settings.ts checks them.
const page = (key: string | null, nonce: string) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mapa</title><style nonce="${nonce}">html,body,#map{height:100%;margin:0}</style></head><body><div id="map" data-key="${key ?? ""}"></div><script data-cfasync="false" nonce="${nonce}" src="/api/store/map/google.js"></script></body></html>`

/** The frame's script. The same for everyone, so the key and the nonce stay in the page. */
export const googleMapScript = `const { key } = document.getElementById("map").dataset, { nonce } = document.currentScript
const send = (type, at) => parent.postMessage({ primos: type, ...at }, location.origin)
const plain = at => ({ lat: at.lat(), lng: at.lng() })
let map, pin, wanted
function show() {
  if (!map || !wanted) return
  const { point, start } = wanted
  pin.setMap(point ? map : null)
  if (point) { pin.setPosition(point); map.setCenter(point); map.setZoom(Math.max(16, map.getZoom())) }
  else if (start) { map.setCenter(start); map.setZoom(17) }
}
addEventListener("message", event => { if (event.source === parent && event.origin === location.origin && event.data?.primos === "show") { wanted = event.data; show() } })
window.gm_authFailure = () => send("failed")
// Some faults of the account, such as billing, are told only by a box of Google's over the map.
new MutationObserver(() => { if (document.querySelector(".dismissButton, .gm-err-container")) send("failed") }).observe(document.getElementById("map"), { childList: true, subtree: true })
window.primosMap = () => {
  try {
    map = new google.maps.Map(document.getElementById("map"), { center: ${JSON.stringify(home)}, zoom: 14, minZoom: 9, gestureHandling: "greedy", clickableIcons: false, streetViewControl: false, mapTypeControl: false, fullscreenControl: false, cameraControl: false, zoomControl: true, controlSize: 48 })
    pin = new google.maps.Marker()
    map.addListener("click", event => send("pick", plain(event.latLng)))
    map.addListener("idle", () => send("center", plain(map.getCenter())))
    show()
  } catch { send("failed") }
}
send("hello")
if (!key) send("failed")
else {
  const script = document.createElement("script")
  script.nonce = nonce
  script.src = "https://maps.googleapis.com/maps/api/js?" + new URLSearchParams({ key, v: "quarterly", loading: "async", callback: "primosMap", language: "pt-BR", region: "BR" })
  script.onerror = () => send("failed")
  document.head.append(script)
}
`
