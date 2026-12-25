import { useState } from "react"
import { install, installByHand, useOffer } from "./install.ts"
import { closeInvite, loadInviteClosed } from "./keep.ts"

export default function Install() {
  const offer = useOffer()
  if (offer) return <section><h2>App da loja</h2><button type="button" className="button" onClick={install}>Instalar neste aparelho</button></section>
  return installByHand() ? <section><h2>App da loja</h2><p>Para instalar, toque em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>.</p></section> : null
}

/** On the home page, so an iPhone's customer installs before ordering: an order made in Safari never reaches the app. */
export function InstallInvite() {
  const offer = useOffer(), [closed, setClosed] = useState(loadInviteClosed)
  if (closed || (!offer && !installByHand())) return null
  return <section className="invite" aria-label="App da loja">
    <p><b>Instale o app da loja</b>{!offer && <span>Para receber avisos do pedido, toque em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>.</span>}</p>
    {offer && <button type="button" className="button" onClick={install}>Instalar</button>}
    <button type="button" className="close" aria-label="Fechar o convite para instalar" onClick={() => { closeInvite(); setClosed(true) }}>×</button>
  </section>
}
