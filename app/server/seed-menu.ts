import { db } from "./db.ts"
import { currentMenu, ensureMenu } from "./menu.ts"

try {
  await ensureMenu()
  const menu = await currentMenu()
  console.log(`Menu v${menu.version}: ${menu.items.length} products`)
} finally {
  await db.$disconnect()
}
