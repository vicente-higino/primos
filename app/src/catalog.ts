import type { OrderSource, Station } from "./domain.ts"

// Primos Lanches, Jardim América. Prices in BRL from the public iFood menu.
// A portion is one application or one recipe serving where no weight was listed.
export type Portion = {
  /** Catalog ingredient. The server stamps it on publish; name and unit mirror that row. */
  ingredientId?: number
  name: string
  amount: number
  unit: "un" | "g" | "ml" | "porção"
  station: Station
  /** Option and add-on recipes only: staff may leave it out ("-" + name). Base recipes use the product's `removable`. */
  removable?: boolean
  /** Order lines only: a box or wrapper that left with a pickup or delivery order. Nobody prepares it. */
  packaging?: boolean
}
export type Option = { stockOut?: boolean; id?: string; station?: Station; label: string; price: number; parts: Portion[]
  /** Channels that charge something else. The others use `price`. Resolve it only through `inChannel`. */
  prices?: Partial<Record<OrderSource, number>> }
/** Linked groups share options and recipes. Option prices and quantity rules can vary by product. */
export type Group = { min?: number; max?: number; label: string; options: Option[]; defaultLabel?: string; linkId?: string
  /** Present (including zero) for repeatable choices. Each unit over min adds this fee on top of its option price. */
  extraPrice?: number
  /** Sent on publish only: apply this product's prices to every product in the link. Never stored. */
  samePrices?: boolean
  /**
   * Pizza flavours: one list chosen for each half, stored on order lines under "1ª metade" and "2ª metade" as before.
   * Option prices are per half; a whole pizza of one flavour is the same flavour on both halves.
   */
  halves?: boolean }
export type Component = { productId: string; quantity: number }
export type Product = {
  components?: Component[]
  routes?: Station[]
  halfExtras?: boolean
  name: string
  category: string
  station: Station
  base: number
  parts: Portion[]
  /** What one unit takes to leave the restaurant, such as a pizza box. Pickup and delivery only, never part of the recipe. */
  packaging?: Portion[]
  groups: Group[]
  extras: Option[]
  limit: number
  removable: string[]
}

export type MenuItem = Product & {
  /**
   * Linked add-ons: products sharing it have the same add-ons (names, ingredients, stations), limit and half pricing.
   * Each keeps its own prices and ingredient quantities, so pizza sizes keep their scaling.
   */
  extrasLinkId?: string
  /** Sent on publish only: apply this product's add-on prices to every product in the link. Never stored. */
  extrasSamePrices?: boolean
  stockOut?: boolean
  /** No packaging left: sold only to eat in. */
  packagingOut?: boolean
  /** Removable ingredients marked Esgotado: the product goes out without them. */
  missing?: string[]
  id: string
  availability: "active" | "soldOut" | "archived"
  minutes: number | null
  prices: Partial<Record<OrderSource, number>>
}
export type CatalogIngredient = { id: number; name: string; unit: Portion["unit"] }
/** `stations`: where recipes prepare it, so each kitchen screen lists only its own ingredients. */
export type IngredientEntry = CatalogIngredient & { available: boolean; tracked: boolean; hidden: boolean; products: string[]; stations: Station[]
  /** Stations whose "Ingredientes da fila" summary shows this ingredient's total. */
  highlight: Station[] }
export type Menu = { stockVersion?: number; version: number; items: MenuItem[]; canEdit: boolean; ingredients?: CatalogIngredient[] }

function part(station: Station, name: string, amount = 1, unit: Portion["unit"] = "un"): Portion {
  return { station, name, amount, unit }
}

function option(label: string, price: number, ...parts: Portion[]): Option {
  return { label, price, parts }
}

function product(category: string, station: Station, name: string, base: number, parts: Portion[], config: Partial<Product> = {}): Product {
  return { category, station, name, base, parts, groups: [], extras: [], limit: 0, removable: [], ...config }
}

const sauces = ["Ketchup", "Mostarda", "Maionese", "Milho", "Ervilha", "Tomate cru", "Cebola crua", "Pimentão cru", "Queijo ralado", "Batata palha"]
const toppings = (station: Station) => sauces.map(name => part(station, name, 1, "porção"))
const grill = (name: string, count = 1) => part("Grill", name, count)
const patty = "Hambúrguer"
function additions(station: Station, price: number) {
  return ["Queijo prato", "Presunto", "Ovo", "Catupiry", "Cheddar", "Carne", "Bacon"]
    .filter(name => station !== "HotDog" || (name !== "Carne" && name !== "Ovo"))
    .map(name => option(name, name === "Catupiry" ? price + 1 : price,
      part(station, name === "Carne" ? patty : name, 1, name === "Catupiry" ? "porção" : "un")))
}

function burger(name: string, price: number, count: number, ...fillings: Portion[]) {
  return product("Sanduíches", "Grill", name, price,
    [grill("Pão de hambúrguer"), grill(patty, count), ...fillings, ...toppings("Grill")],
    { extras: additions("Grill", 6), limit: 7, removable: [...fillings.map(i => i.name), ...sauces] })
}

const sandwiches = [
  product("Sanduíches", "HotDog", "Cachorro quente (20cm)", 21,
    [part("HotDog", "Pão de cachorro-quente 20 cm"), ...toppings("HotDog")], {
      groups: [{ label: "Recheio", options: [
        option("Salsicha", 0, part("HotDog", "Salsicha")),
        option("Linguiça", 0, part("HotDog", "Linguiça")),
        option("½ salsicha + ½ linguiça", 1, part("HotDog", "Salsicha", 0.5), part("HotDog", "Linguiça", 0.5)),
      ] }],
      extras: additions("HotDog", 6), limit: 7, removable: sauces,
    }),
  burger("X-tudo", 21, 1, grill("Queijo prato"), grill("Presunto"), grill("Bacon"), grill("Ovo")),
  burger("Big primo", 32, 2, grill("Queijo prato", 2), grill("Presunto", 2), grill("Bacon", 2), grill("Ovo")),
  burger("X-egg", 20.5, 1, grill("Queijo prato"), grill("Presunto"), grill("Ovo")),
  burger("X-bacon", 20.5, 1, grill("Queijo prato"), grill("Presunto"), grill("Bacon")),
  burger("Duplo cheddar", 21, 2, grill("Cheddar", 2)),
  burger("X-duplo", 21, 2, grill("Queijo prato", 2)),
  burger("X-burguer", 16, 1, grill("Queijo prato")),
  product("Sanduíches", "Grill", "Misto quente", 11, [grill("Queijo prato"), grill("Presunto")], {
    groups: [{ label: "Pão", options: ["Pão de hambúrguer", "Pão de forma integral"].map(name => option(name, 0, grill(name))) }],
    extras: additions("Grill", 4), limit: 7,
  }),
  burger("Hambúrguer", 15, 1),
]

// Each price is for one half, in 45 / 40 / 30 cm order.
const flavors: [string, number[], string[]][] = [
  ["Mussarela", [35.25, 31.25, 19.25], []],
  ["Calabresa", [35.25, 31.25, 19.25], ["Calabresa", "Cebola"]],
  ["Calabresa com alho", [37.75, 31.25, 22.75], ["Calabresa", "Alho", "Cebola"]],
  ["Portuguesa", [39.25, 33.75, 26.25], ["Calabresa", "Cebola", "Tomate", "Pimentão", "Milho", "Ervilha", "Ovo", "Presunto", "Azeitona"]],
  ["Presunto", [35.25, 31.25, 19.25], ["Presunto"]],
  ["Bacon", [37.75, 32.75, 21.75], ["Bacon", "Cebola", "Azeitona"]],
  ["Bacon com ovos", [38.25, 33.25, 22.75], ["Bacon", "Ovo ralado", "Cebola", "Azeitona"]],
  ["Mista", [37.75, 31.75, 22.75], ["Calabresa", "Presunto", "Cebola"]],
  ["Atum", [37.75, 32.75, 21.75], ["Atum", "Cebola", "Azeitona"]],
  ["Napolitana", [35.25, 31.75, 19.25], ["Tomate", "Parmesão ralado"]],
  ["Marguerita", [38.25, 32.75, 21.75], ["Tomate", "Manjericão", "Parmesão ralado"]],
  ["Quatro queijos", [39.25, 33.75, 26.25], ["Catupiry", "Cheddar", "Parmesão ralado"]],
  ["Frango com Catupiry", [39.25, 33.75, 26.25], ["Frango desfiado", "Catupiry"]],
  ["Alho", [36.25, 31.75, 21.75], ["Alho picado"]],
  ["Lombo canadense", [39.25, 33.75, 26.25], ["Lombo canadense fatiado", "Azeitona", "Cebola"]],
  ["Banana", [36.25, 31.75, 21.75], ["Banana", "Leite condensado", "Canela"]],
]
const guarana = "Guaraná Antarctica 1,5 L"
const soda = (count: number) => option(count ? count + "× " + guarana : "Sem refrigerante",
  14.5 * count, ...(count ? [part("Drinks", guarana, count)] : []))

/** Topping portions on half a pizza, scaled by area from one portion on half a Média 30cm. */
export const halfScale = { "Gigante 45cm": 2.25, "Família 40cm": 1.778, "Média 30cm": 1 } as const

const pizzas = (Object.keys(halfScale) as (keyof typeof halfScale)[]).map((size, index) => {
  const topping = (name: string) => part("Pizza", name, halfScale[size], "porção")
  const halves = flavors.map(([name, prices, ingredients]) => option(name, prices[index],
    topping("Mussarela"), ...(name === "Banana" ? [] : [topping("Molho"), topping("Orégano")]), ...ingredients.map(topping)))
  return product("Pizzas", "Pizza", "Pizza " + size, 0, [part("Pizza", "Disco " + size)], {
    groups: [
      { label: "Sabores", halves: true, options: halves },
      { label: "Refrigerante", ...(index === 2 ? { defaultLabel: "Sem refrigerante" } : {}), options: (index === 2 ? [0, 1, 2, 3, 4] : [0, 1]).map(soda) },
    ],
    extras: ["Cheddar", "Catupiry", "Azeitona", "Calabresa", "Presunto", "Milho", "Ervilha", "Cebola", "Tomate", "Pimentão", "Ovo ralado", "Bacon", "Alho"]
      .map(name => option(name, 7, topping(name))),
    limit: 10,
  })
})

const potatoes = (grams: number) => part("Fryer", "Batata frita", grams, "g")
const cheddar = part("Fryer", "Cheddar", 1, "porção")
const catupiry = part("Fryer", "Catupiry", 1, "porção")
const fries = [
  product("Batata frita", "Fryer", "Batata pequena 145g", 11, [potatoes(145)]),
  product("Batata frita", "Fryer", "Batata média 215g", 15, [potatoes(215)]),
  product("Batata frita", "Fryer", "Batata grande 465g", 35.5, [potatoes(465), part("Fryer", "Bacon", 1, "porção")], {
    groups: [{ label: "Cobertura", options: [
      option("Sem cheddar ou Catupiry", 0), option("Com cheddar", 0, cheddar),
      option("Com Catupiry", 3, catupiry), option("Com cheddar e Catupiry", 5, cheddar, catupiry),
    ] }],
  }),
]

function packaged(name: string, price: number, flavors: string[] = [], station: Station = "Packing") {
  return product(station === "Packing" ? "Doces" : "Bebidas", station, name, price,
    flavors.length ? [] : [part(station, name)], {
      groups: flavors.length ? [{ label: "Sabor", options: flavors.map(label => option(label, 0, part(station, name + " · " + label))) }] : [],
    })
}

const drinks = [
  packaged("Guaravita", 4, [], "Drinks"),
  packaged("Lata", 8, ["Coca", "Pepsi", "Guaraná", "Fanta laranja", "Fanta uva"], "Drinks"),
  product("Bebidas", "Drinks", "H2oh", 9, [], {
    groups: [{ label: "Sabor", options: [option("Limoneto", 9, part("Drinks", "H2oh Limoneto"))] }],
  }),
  packaged("Guaraviton", 8, [], "Drinks"),
  product("Bebidas", "Drinks", "Água mineral", 0, [], {
    groups: [{ label: "Tamanho", options: [
      option("500 ml com gás", 5, part("Drinks", "Água com gás 500 ml")),
      option("500 ml sem gás", 4, part("Drinks", "Água sem gás 500 ml")),
    ] }],
  }),
  product("Bebidas", "Drinks", "Refrigerante 2l ou 1,5l", 0, [], {
    groups: [{ label: "Sabor", options: [option(guarana, 14.5, part("Drinks", guarana))] }],
  }),
]
const sweets = [
  packaged("Halls", 3, ["Preta extra forte", "Morango", "Menta", "Cereja", "Morango creamy"]),
  packaged("Mentos 32g", 3, ["Ice cherry", "Fruit", "Yogurt morango"]),
  packaged("M&m's 45g", 5, ["Chocolate", "Amendoim"]),
  packaged("Prestigio 33g", 3.5),
  packaged("Trident", 3.5, ["Melancia", "Tutti-frutti", "Canela", "Hortelã", "Menta"]),
  packaged("Chiclete flics", 2),
  packaged("Chokito 32g", 3.5),
]

export const menuItems = [...sandwiches, ...pizzas, ...fries, ...drinks, ...sweets]
