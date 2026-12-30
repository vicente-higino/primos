import { lazy, Suspense, useState } from "react"
// Only as an address: the store's styles must not touch the staff's screens, so they come and go with the Totem.
import styles from "../store/store.css?url"
import type { Menu } from "./catalog"
import ScreenGuard from "./ScreenGuard"

const Totem = lazy(() => import("./totem/Totem"))

export type KioskProps = { menu: Menu; /** Some promotion is in force: ask the server for the price. */ offers: boolean }
/** The dedicated Totem, with the pages, photos and drawings of the online store. */
export default function Kiosk(props: KioskProps) {
  const [styled, setStyled] = useState(false), show = () => setStyled(true)
  return <><link rel="stylesheet" href={styles} onLoad={show} onError={show} />{styled && <ScreenGuard alone><Suspense fallback={null}><Totem {...props} /></Suspense></ScreenGuard>}</>
}
