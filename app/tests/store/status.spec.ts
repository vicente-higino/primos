import { mkdirSync } from "node:fs"
import { expect, test } from "@playwright/test"
import type { Hours } from "../../src/store/hours"
import { boss, press, signIn } from "./session"

const shots = "data/store-shots", clock = (at: number) => new Date(at - 3 * 3_600_000).toISOString().slice(11, 16), text = (at: number) => { const [h, m] = clock(at).split(":"); return Number(h) + "h" + (m === "00" ? "" : m) }

test("tells what the store is doing and changes only today's hours", async ({ page }, info) => {
  mkdirSync(shots, { recursive: true })
  const manager = await boss(page), before = (await manager.get("online/store")).draft, hour = 3_600_000, closes = Math.floor(Date.now() / hour) * hour + 4 * hour
  const publish = async (hours: Hours["periods"], cutoffMinutes: number) => { const { draftVersion } = await manager.get("online/store"); await manager.post("online/store/draft", { section: "hours", draftVersion, values: { hours, cutoffMinutes } }); await manager.post("online/store/publish", { draftVersion: draftVersion + 1, note: "Horários" }) }
  const kinds = async () => (await (await page.request.get(info.project.use.baseURL + "/api/store/menu")).json()).kinds, shot = async (name: string) => { await page.screenshot({ path: `${shots}/${info.project.name}-status-${name}.png` }); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0) }
  await publish([{ days: [1, 2, 3, 4, 5, 6, 7], from: clock(closes - 6 * hour), to: clock(closes) }], 15)
  try {
    const tap = press(page), dialog = page.getByRole("dialog"), title = (name: string) => expect(page.getByRole("heading", { name, exact: true })).toBeVisible(), button = (name: string) => page.getByRole("button", { name, exact: true })
    await signIn(page); await page.goto(new URL("/#/pedidos-online", page.url()).href)
    await title("Aberta agora"); await expect(page.getByText(`Até ${text(closes)} · último pedido às ${text(closes - 15 * 60_000)}`)).toBeVisible(); await shot("open")

    await tap(button("Fechar mais cedo hoje")); await expect(dialog.getByRole("button", { name: "Fechar mais cedo" })).toBeDisabled()
    await tap(dialog.getByRole("button", { name: "Só entrega" })); await tap(dialog.getByRole("button", { name: "Agora" })); await expect(dialog.getByText("fecha agora")).toBeVisible(); await shot("close"); await tap(dialog.getByRole("button", { name: "Fechar mais cedo" }))
    await expect(page.getByText(/Fechada agora · abre/)).toBeVisible(); await expect.poll(async () => (await kinds()).delivery.reason).toBe("closed"); expect((await kinds()).pickup.now).toBe(true); await shot("split")
    await tap(button("Abrir entrega agora")); await tap(dialog.getByRole("button", { name: "Outro" })); await dialog.getByLabel("Horário").fill(clock(closes + hour)); await expect(dialog.getByText(new RegExp("último pedido às " + text(closes + 45 * 60_000)))).toBeVisible(); await shot("other"); await tap(dialog.getByRole("button", { name: "Abrir agora" }))
    await expect.poll(async () => (await kinds()).delivery.now).toBe(true)
    await tap(button("Voltar ao horário normal")); await expect(button("Voltar ao horário normal")).toBeHidden()

    await tap(button("Fechar mais tarde hoje")); await tap(dialog.getByRole("button", { name: text(closes + hour / 2), exact: true })); await tap(dialog.getByRole("button", { name: "Fechar mais tarde" }))
    await expect(page.getByText(new RegExp(`^Até ${text(closes + hour / 2)} ·`))).toBeVisible(); await expect(page.getByText(/mudado só hoje/)).toBeVisible(); await tap(button("Voltar ao horário normal"))

    await tap(button("+20 min").first()); await expect(page.getByText("Prazo maior: preparo +20 min")).toBeVisible(); await tap(button("Normal").first())
    await tap(button("Pausar")); await tap(dialog.getByRole("button", { name: /Até a próxima abertura/ })); await shot("pause"); await tap(dialog.getByRole("button", { name: "Pausar", exact: true }))
    await title("Pausada"); await expect(page.getByText(/^Volta amanhã às|^Volta às/)).toBeVisible(); await shot("paused"); await tap(button("Retomar")); await title("Aberta agora")
    await manager.post("online/store/open", { accepting: false }); await page.reload(); await title("Loja desligada"); await shot("off"); await tap(button("Ligar loja")); await title("Aberta agora")
  } finally {
    if ((await manager.get("online")).switches.today) await manager.post("online/today", { action: "normal", kinds: [], to: null })
    await manager.post("online/pause", { pause: null, until: null }); await manager.post("online/store/open", { accepting: true }); await publish(before.hours, before.cutoffMinutes)
  }
})
