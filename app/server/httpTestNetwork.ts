import { BlockList } from "node:net"
import { networkInterfaces } from "node:os"

type ListenerOptions = {
  host: string
  loopback: boolean
  tls: boolean
  flag?: string
  phoneAddress?: string
}

export function httpTestNetwork(options: ListenerOptions, interfaces = networkInterfaces()) {
  const { loopback, tls, flag, phoneAddress } = options
  if (phoneAddress !== undefined) {
    if (!loopback || tls || !phoneAddress || phoneAddress === "0.0.0.0") {
      throw new Error("HTTP phone testing requires a private IPv4 interface and a loopback API.")
    }
  } else {
    if (loopback) return
    if (flag !== "1") {
      if (tls) return
      throw new Error("LAN binding requires trusted TLS files. Set API_TLS_CERT_PATH and API_TLS_KEY_PATH before using a non-loopback API_HOST.")
    }
    if (tls) throw new Error("HTTP testing cannot be combined with TLS files.")
  }
  const host = phoneAddress ?? options.host
  const candidates = Object.values(interfaces).flat().filter(item =>
    item?.family === "IPv4" && !item.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address)
    && (host === "0.0.0.0" || item.address === host))
  const lan = candidates[0]
  if (candidates.length !== 1 || !lan?.cidr) {
    throw new Error("HTTP testing requires one private IPv4 interface. Set API_HOST to its address.")
  }
  const allowedPeers = new BlockList()
  allowedPeers.addSubnet(lan.address, Number(lan.cidr.split("/")[1]))
  return { address: lan.address, allowedPeers }
}
