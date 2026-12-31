const store = Number(process.env.PRIMOS_STORE_TEST_PORT ?? 5480)
export const ports = { store, api: store + 30_000, mail: store + 20_000, bank: store + 25_000, chat: store + 27_000 }
export const folder = "node_modules/.tmp/store-" + store
export const sessionFile = folder + "/session.json"
