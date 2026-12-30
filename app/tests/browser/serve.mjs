import { build, preview } from "vite"

const buildOptions = {
  outDir: "node_modules/.tmp/browser-fixtures",
  rolldownOptions: { input: ["tests/browser/orders.html", "tests/browser/busy.html", "tests/browser/deliveries.html", "tests/browser/cash.html", "tests/browser/courier.html", "tests/browser/shell.html", "tests/browser/picker.html", "tests/browser/delivery.html", "tests/browser/sound.html", "tests/browser/whatsapp.html"] },
}
await build({ build: buildOptions })
await preview({ build: buildOptions, preview: { host: "127.0.0.1", port: Number(process.env.PRIMOS_FIXTURE_PORT ?? 5397), strictPort: true } })
