import type { OrderSource, Station } from "./domain.ts"

// Primos Lanches, Jardim América. The restaurant's own menu as of 2026-12-29, in BRL: printed prices, and iFood's where they differ.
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

/** What a new database starts with. Products that share a link id share their list of options. */
export type SeedProduct = Product & Pick<MenuItem, "extrasLinkId"> & { prices?: MenuItem["prices"] }
/** iFood keeps its own price where the printed menu changed the others. */
const onIfood = <T extends object>(item: T, price: number) => ({ ...item, prices: { iFood: price } })
const dearer = (label: string, price: number, ifood: number, ...parts: Portion[]) =>
  price === ifood ? option(label, price, ...parts) : onIfood(option(label, price, ...parts), ifood)

/** Options counted by unit are chosen by id on order lines, so the seed gives them one that the demo orders can use. */
const counted = (id: string, choice: Option): Option => ({ ...choice, id })

const sauces = ["Ketchup", "Mostarda", "Maionese", "Milho", "Ervilha", "Tomate", "Cebola", "Pimentão", "Queijo ralado", "Batata palha"]
const toppings = (station: Station) => sauces.map(name => part(station, name, 1, "porção"))
const grill = (name: string, count = 1) => part("Grill", name, count)
const patty = "Hambúrguer", chicken = "Hambúrguer de frango"
const additions = (price: number, names = ["Queijo prato", "Presunto", "Ovo", "Catupiry", "Cheddar", "Bacon"]) =>
  names.map(name => name === "Catupiry" ? option(name, price + 1, part("Grill", name, 1, "porção")) : option(name, price, grill(name === "Carne" ? patty : name)))
const sandwichExtras = { extras: additions(6), extrasLinkId: "adicionais-sanduiches", limit: 7 }

/** The meats are counted: one or two come in the price, and up to two more cost R$ 6 each. */
const meats = (count: number): Group => ({ label: "Carne", min: count, max: count + 2, extraPrice: 6, defaultLabel: patty, linkId: "carnes-sanduiches",
  options: [counted("carne-hamburguer", option(patty, 0, grill(patty))), counted("carne-frango", option(chicken, 0, grill(chicken))),
    counted("carne-picanha", option("Hambúrguer de picanha", 5, grill("Hambúrguer de picanha")))] })
const burger = (name: string, price: number, meat: Group, ...fillings: Portion[]): SeedProduct => ({
  ...product("Sanduíches", "Grill", name, price, [grill("Pão de hambúrguer"), ...fillings, ...toppings("Grill")],
    { groups: [meat], removable: [...fillings.map(i => i.name), ...sauces] }), ...sandwichExtras })

const sandwiches: SeedProduct[] = [
  onIfood({ ...product("Sanduíches", "HotDog", "Cachorro quente (20cm)", 19,
    [part("HotDog", "Pão de cachorro-quente 20 cm"), ...toppings("HotDog")], {
      groups: [{ label: "Recheio", options: [
        option("Salsicha", 0, part("HotDog", "Salsicha", 2)),
        option("Linguiça", 0, part("HotDog", "Linguiça")),
        option("½ salsicha + ½ linguiça", 1, part("HotDog", "Salsicha"), part("HotDog", "Linguiça", 0.5)),
      ] }],
      removable: sauces,
    }), ...sandwichExtras }, 10),
  onIfood(burger("X-tudo", 19, meats(1), grill("Queijo prato"), grill("Presunto"), grill("Bacon"), grill("Ovo")), 16),
  onIfood(burger("Big primo", 26, meats(2), grill("Queijo prato", 2), grill("Presunto", 2), grill("Bacon", 2), grill("Ovo")), 27),
  onIfood(burger("X-egg", 17, meats(1), grill("Queijo prato"), grill("Presunto"), grill("Ovo")), 15.5),
  // Without bacon it is another sandwich, so nobody takes it off.
  onIfood({ ...burger("X-bacon", 17, meats(1), grill("Queijo prato"), grill("Presunto"), grill("Bacon")), removable: ["Queijo prato", "Presunto", ...sauces] }, 15.5),
  onIfood(burger("Duplo cheddar", 18, meats(2), grill("Cheddar", 2)), 16),
  onIfood(burger("X-duplo", 18, meats(2), grill("Queijo prato", 2)), 16),
  onIfood(burger("X-burguer", 12, meats(1), grill("Queijo prato")), 11),
  product("Sanduíches", "Grill", "Misto quente", 6, [grill("Queijo prato"), grill("Presunto")], {
    groups: [{ label: "Pão", options: ["Pão de hambúrguer", "Pão de forma integral"].map(name => option(name, 0, grill(name))) }],
    extras: additions(4, ["Queijo prato", "Presunto", "Ovo", "Catupiry", "Cheddar", "Carne", "Bacon"]), limit: 7,
  }),
  onIfood(burger("Hambúrguer", 11, meats(1)), 10),
]

// Printed prices of a whole pizza and iFood's of one half, in 45 / 40 / 30 cm order.
const flavors: [name: string, whole: number[], ifoodHalf: number[], ingredients: string[]][] = [
  ["Mussarela", [63, 51, 36], [35.25, 31.25, 19.25], []],
  ["Calabresa", [63, 52, 36], [35.25, 31.25, 19.25], ["Calabresa", "Cebola"]],
  ["Calabresa com alho", [66, 54, 38], [37.75, 31.25, 22.75], ["Calabresa", "Alho", "Cebola"]],
  ["Portuguesa", [68, 57, 39], [39.25, 33.75, 26.25], ["Calabresa", "Cebola", "Tomate", "Pimentão", "Milho", "Ervilha", "Ovo", "Presunto", "Azeitona"]],
  ["Presunto", [63, 51, 36], [35.25, 31.25, 19.25], ["Presunto"]],
  ["Bacon", [65, 54, 37], [37.75, 32.75, 21.75], ["Bacon", "Cebola", "Azeitona"]],
  ["Bacon com ovos", [66, 54, 38], [38.25, 33.25, 22.75], ["Bacon", "Ovo ralado", "Cebola", "Azeitona"]],
  ["Mista", [66, 54, 38], [37.75, 31.75, 22.75], ["Calabresa", "Presunto", "Cebola"]],
  ["Atum", [64, 53, 37], [37.75, 32.75, 21.75], ["Atum", "Cebola", "Azeitona"]],
  ["Napolitana", [64, 53, 37], [35.25, 31.75, 19.25], ["Tomate", "Parmesão ralado"]],
  ["Marguerita", [64, 53, 37], [38.25, 32.75, 21.75], ["Tomate", "Manjericão", "Parmesão ralado"]],
  ["Quatro queijos", [67, 56, 39], [39.25, 33.75, 26.25], ["Catupiry", "Cheddar", "Parmesão ralado"]],
  ["Frango com Catupiry", [70, 58, 41], [39.25, 33.75, 26.25], ["Frango desfiado", "Catupiry"]],
  ["Alho", [64, 53, 37], [36.25, 31.75, 21.75], ["Alho picado"]],
  ["Lombo canadense", [67, 57, 39], [39.25, 33.75, 26.25], ["Lombo canadense fatiado", "Azeitona", "Cebola"]],
  // Not on the printed menu: one price everywhere.
  ["Banana", [72.5, 63.5, 43.5], [36.25, 31.75, 21.75], ["Banana", "Leite condensado", "Canela"]],
]
const guarana = "Guaraná Antarctica 1,5 L"
const pizzaBox = (size: string) => [part("Pizza", "Caixa de pizza " + size)]

/** Topping portions on half a pizza, scaled by area from one portion on half a Média 30cm. */
export const halfScale = { "Gigante 45cm": 2.25, "Família 40cm": 1.778, "Média 30cm": 1 } as const

const pizzas = (Object.keys(halfScale) as (keyof typeof halfScale)[]).map((size, index): SeedProduct => {
  const topping = (name: string) => part("Pizza", name, halfScale[size], "porção")
  const halves = flavors.map(([name, whole, ifood, ingredients]) => dearer(name, whole[index] / 2, ifood[index],
    ...["Mussarela", ...(name === "Banana" ? [] : ["Molho", "Orégano"]), ...ingredients].map(each => ({ ...topping(each), removable: true }))))
  return { ...product("Pizzas", "Pizza", "Pizza " + size, 0, [part("Pizza", "Disco " + size)], {
    packaging: pizzaBox(size.slice(-4)), halfExtras: true,
    groups: [
      { label: "Sabores", halves: true, linkId: "sabores-pizzas", options: halves },
      { label: "Refrigerante", min: 0, max: 3, extraPrice: 0, linkId: "refrigerante-pizzas", options: [counted("refrigerante-guarana", dearer("1× " + guarana, 14, 14.5, part("Drinks", guarana)))] },
    ],
    extras: ["Cheddar", "Catupiry", "Azeitona", "Calabresa", "Presunto", "Milho", "Ervilha", "Cebola", "Tomate", "Pimentão", "Ovo ralado", "Bacon", "Alho"]
      .map(name => option(name, 7, topping(name))),
    limit: 10,
  }), extrasLinkId: "adicionais-pizzas" }
})

const potatoes = (grams: number) => part("Fryer", "Batata frita", grams, "g")
const fried = (name: string) => part("Fryer", name, 1, "porção")
const cheddar = fried("Cheddar"), catupiry = fried("Catupiry")
const fries: SeedProduct[] = [
  onIfood(product("Batata frita", "Fryer", "Batata pequena 145g", 10, [potatoes(145)]), 11),
  onIfood(product("Batata frita", "Fryer", "Batata média 210g", 14, [potatoes(210)]), 15),
  onIfood(product("Batata frita", "Fryer", "Batata grande 460g", 34, [potatoes(460), fried("Bacon")], {
    removable: ["Bacon"],
    groups: [{ label: "Cobertura", defaultLabel: "Com cheddar", options: [
      option("Sem cheddar ou Catupiry", 0), option("Com cheddar", 0, cheddar),
      option("Com Catupiry", 3, catupiry), dearer("Com cheddar e Catupiry", 6, 5, cheddar, catupiry),
    ] }],
  }), 35.5),
]

function packaged(name: string, price: number, flavors: string[] = [], station: Station = "Packing") {
  return product(station === "Packing" ? "Doces" : "Bebidas", station, name, price,
    flavors.length ? [] : [part(station, name)], {
      groups: flavors.length ? [{ label: "Sabor", options: flavors.map(label => option(label, 0, part(station, name + " · " + label))) }] : [],
    })
}

const bottle = (name: string, price: number) => option(name, price, part("Drinks", name))
const drinks: SeedProduct[] = [
  onIfood(packaged("Guaravita", 3.5, [], "Drinks"), 4),
  onIfood(packaged("Lata", 7.5, ["Coca", "Pepsi", "Guaraná", "Fanta laranja", "Fanta uva", "Sprite", "Água tônica", "Del Valle"], "Drinks"), 8),
  onIfood(product("Bebidas", "Drinks", "H2oh", 9, [], {
    groups: [{ label: "Sabor", options: [option("Limoneto", 0, part("Drinks", "H2oh Limoneto"))] }],
  }), 18),
  onIfood(packaged("Guaraviton", 7, [], "Drinks"), 8),
  // Whoever packs the order takes the water.
  product("Bebidas", "Packing", "Água mineral", 0, [], {
    groups: [{ label: "Tamanho", options: [
      dearer("500 ml com gás", 4.5, 5, part("Packing", "Água com gás 500 ml")),
      dearer("500 ml sem gás", 3, 4, part("Packing", "Água sem gás 500 ml")),
    ] }],
  }),
  onIfood(product("Bebidas", "Drinks", "Refrigerante 2l ou 1,5l", 0, [], {
    groups: [{ label: "Sabor", options: [bottle(guarana, 14), bottle("Coca-Cola 1,5 L", 14), bottle("Pepsi 1,5 L", 14), bottle("Guaraná Antarctica 1 L", 10)] }],
  }), 0.5),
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
const sweetTopping = (name: string) => part("Pizza", name, 2, "porção")
const latest: SeedProduct[] = [
  product("Batata frita", "Fryer", "Big Batata Primo 660g", 45, [potatoes(460), catupiry, fried("Cebola"), fried("Calabresa"), fried("Bacon")],
    { removable: ["Catupiry", "Cebola", "Calabresa", "Bacon"] }),
  packaged("Ice Tea 300ml", 8, [], "Drinks"),
  burger("Primo Chicken", 18.99, { label: "Carne", min: 1, max: 3, extraPrice: 6, defaultLabel: "Chicken", options: [counted("carne-chicken", option("Chicken", 0, grill(chicken)))] },
    grill("Queijo prato"), grill("Bacon")),
  product("Pizzas", "Pizza", "Pizza doce Média 30cm", 0, [part("Pizza", "Disco Média 30cm")], {
    packaging: pizzaBox("30cm"),
    groups: [{ label: "Sabor", halves: true, options: [
      option("Chocolate", 17.5, ...["Chocolate", "M&M's"].map(sweetTopping)),
      option("Banoffee", 17.5, ...["Banana", "Doce de leite", "Chocolate branco"].map(sweetTopping)),
      option("Romeu e Julieta", 17.5, ...["Queijo minas", "Goiabada"].map(sweetTopping)),
    ] }],
  }),
]

export const menuItems: SeedProduct[] = [...sandwiches, ...pizzas, ...fries, ...drinks, ...sweets, ...latest]
