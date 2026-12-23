import { manage, ManagementError } from "./manager.ts"
import { db } from "./db.ts"
import { screenStations } from "../src/stations.ts"

const [action, deviceId] = process.argv.slice(2)
try {
  if (action === "list") {
    const devices = await db.device.findMany({
      select: { id: true, name: true, station: true, otherStations: true, terminal: true, createdAt: true }, orderBy: { createdAt: "asc" },
    })
    if (!devices.length) console.log("No registered devices.")
    for (const device of devices) console.log([device.id, device.name, (screenStations(device).join("+") || device.terminal) ?? "General", device.createdAt.toISOString()].join("\t"))
  } else if (action === "revoke" && deviceId) {
    try {
      await manage({ action: "revokeDevice", id: deviceId }, "terminal")
      console.log("Device revoked.")
    } catch (error) {
      if (!(error instanceof ManagementError)) throw error
      console.error(error.message)
      process.exitCode = 1
    }
  } else {
    console.error("Usage: npm run devices -- list | revoke <device-id>")
    process.exitCode = 1
  }
} finally {
  await db.$disconnect()
}
