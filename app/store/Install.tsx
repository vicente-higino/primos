import { install, installByHand, useOffer } from "./install.ts"

export default function Install() {
  const offer = useOffer()
  if (offer) return <section><h2>App da loja</h2><button type="button" className="button" onClick={install}>Instalar neste aparelho</button></section>
  return installByHand() ? <section><h2>App da loja</h2><p>Para instalar, toque em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>.</p></section> : null
}
