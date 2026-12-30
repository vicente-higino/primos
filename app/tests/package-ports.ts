import { createServer, type Server } from "node:net"

/*
 * Ports for the tests that start the Windows package. A launcher only notes its ports in its own data folder, so while
 * it is stopped they look free to any other launcher, and two tests could take each other's. Each test process holds a
 * block of its own instead, away from the range the installed Primos uses.
 * The first port of the block is held open from start to end. Windows gives a port to one program only and takes it back
 * when that program ends, also after a crash, so nothing is left locked and there is no moment between looking and taking.
 */
const first = 16_000, size = 400, blocks = 20

const listen = (port: number) => new Promise<Server | null>(done => {
  const server = createServer(socket => socket.destroy())
  server.once("error", () => done(null))
  server.listen({ port, host: "127.0.0.1", exclusive: true }, () => done(server))
})

/** Takes a block nobody else holds. port(n) is its nth port; env keeps the launcher's own choices inside it. */
export async function reservePorts() {
  for (let block = 0; block < blocks; block++) {
    const start = first + block * size, lock = await listen(start)
    if (!lock) continue
    // Another program may be using a port inside.
    const held = await Promise.all(Array.from({ length: size - 1 }, (_, n) => listen(start + n + 1)))
    await Promise.all(held.map(server => server && new Promise(done => server.close(done))))
    if (held.includes(null)) { lock.close(); continue }
    lock.unref()
    return {
      start,
      port(n: number) {
        if (n < 100 || n >= size) throw new Error("The first 100 ports of a block are for the launcher to choose from")
        return start + n
      },
      env: { PRIMOS_TEST: "1", PRIMOS_TEST_PORTS: String(start + 1) },
      release: () => new Promise<void>(done => lock.close(() => done())),
    }
  }
  throw new Error("No free block of ports for this test")
}
