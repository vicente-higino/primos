import { db } from "./db.ts"

const [action, deviceId] = process.argv.slice(2)
try {
  if (action === "list") {
    const devices = await db.device.findMany({
      select: { id: true, name: true, station: true, createdAt: true }, orderBy: { createdAt: "asc" },
    })
    if (!devices.length) console.log("No paired devices.")
    for (const device of devices) console.log([device.id, device.name, device.station ?? "General", device.createdAt.toISOString()].join("\t"))
  } else if (action === "revoke" && deviceId) {
    const { count } = await db.device.deleteMany({ where: { id: deviceId } })
    if (count) console.log("Device revoked.")
    else {
      console.error("Device not found.")
      process.exitCode = 1
    }
  } else {
    console.error("Usage: npm run devices -- list | revoke <device-id>")
    process.exitCode = 1
  }
} finally {
  await db.$disconnect()
}
