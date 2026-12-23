import type { LayerSpecification, StyleSpecification } from "maplibre-gl"
import font from "@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff2?url"

/** The library labels the map and its controls in English unless told otherwise. */
export const mapLocale = {
  "Map.Title": "Mapa", "Marker.Title": "Marcador no mapa", "NavigationControl.ZoomIn": "Ampliar", "NavigationControl.ZoomOut": "Reduzir",
}

export type Coverage = { bounds: [number,number,number,number]; revision: number }
export function mapStyle(info: Coverage | null): StyleSpecification {
  const layers: LayerSpecification[] = [{ id: "land", type: "background", paint: { "background-color": "#f2f0e9" } }]
  const base = { source: "metro", "source-layer": "base" }
  for (const [kind, color] of [["park","#c8e4c0"], ["water","#a9d6e6"], ["building","#dedad1"]]) {
    layers.push({ ...base, id: kind, type: "fill", filter: ["==", "kind", kind], paint: { "fill-color": color } })
  }
  for (const [id, kind, color, width] of [
    ["river","river","#91cbdc",4], ["coast","coast","#91cbdc",5],
    ["outline","road","#d4d1c9",10], ["major-outline","major","#d4b079",15],
    ["road","road","#ffffff",8], ["major","major","#ffdf9e",13],
  ] as const) {
    layers.push({ ...base, id, type: "line", filter: ["==", "kind", kind],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": color, "line-width": ["interpolate", ["exponential", 1.35], ["zoom"], 9, .8, 16, width, 19, width*3] },
    })
  }
  for (const [kind, minzoom, size] of [["road",14,12],["major",12,13],["landmark",15,12],["suburb",11,15],["city",9,17]] as const) {
    const road = kind === "major" || kind === "road"
    layers.push({ ...base, id: kind + "-name", type: "symbol", minzoom,
      maxzoom: kind === "city" ? 13 : kind === "suburb" ? 16 : 24, filter: ["==", "kind", kind],
      layout: { "text-field": ["get","label"], "text-size": size, "text-font": ["Noto Sans"],
        "symbol-placement": road ? "line" : "point", "text-padding": 5 },
      paint: { "text-color": kind === "landmark" ? "#24664e" : "#384957", "text-halo-width": 1.8, "text-halo-color": "#ffffff" },
    })
  }
  layers.push({ ...base, id:"house-numbers", type:"symbol", minzoom:17,
    filter:["==","kind","number"], layout:{ "text-field":["get","label"], "text-font":["Noto Sans"],
      "text-size":13, "text-padding":3 }, paint:{ "text-color":"#513726", "text-halo-color":"#fff", "text-halo-width":2 } })
  return {
    version: 8, "font-faces": { "Noto Sans": new URL(font, location.href).href },
    sources: info ? { metro: { type: "vector", minzoom: 9, maxzoom: 15, bounds: info.bounds,
      tiles: [location.origin + "/api/map/tiles/{z}/{x}/{y}?v=" + info.revision] } } : {},
    layers: info ? layers : layers.slice(0,1),
  }
}
