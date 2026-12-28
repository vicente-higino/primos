import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import AiDashboard from "./AiDashboard"
import { request } from "./api"
import { LocalMap } from "./LocalMap"
import { restaurantPoint, cloudflareUses, connectedFields, serviceState, settingAreas, settingField, settingGroups, type ServiceId, type SettingChanges, type SettingName, type SettingState, type SettingsView } from "./settings"
import { card, Entry } from "./ManagementHome"
import { Notice } from "./Shell"
import type { CopyStatus, NetworkStatus, TunnelStatus } from "./network"
import { managementPanel, managementRow, reviewContent, stack } from "./styles"
import { ChoiceGroup, Field, Modal, Loading } from "./ui"
import { WhatsappConnection } from "./whatsapp/WhatsappConnection"

const endpoint = "/api/settings"
const when = (date: string) => new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
const reason = (error: unknown) => error instanceof Error ? error.message : "Não foi possível salvar."

function stateText(name: SettingName, saved: SettingState) {
  if (saved.state === "unreadable") return "Ilegível neste computador. Informe novamente."
  if (saved.state === "saved") return "Salvo em " + when(saved.updatedAt!)
  const { initial } = settingField(name)
  return initial ? "Padrão: " + initial : "Não configurado"
}

function Group({ group, view, online, seeking, update, open }: {
  group: typeof settingGroups[number]; view: SettingsView; online: boolean; update: (view: SettingsView) => void; open: (service: ServiceId) => void
  /** Still asking Windows for this computer's addresses. */
  seeking: boolean
}) {
  const [draft, setDraft] = useState<Partial<Record<SettingName, string>>>({})
  const [errors, setErrors] = useState<Partial<Record<SettingName, string>>>({})
  const [removing, setRemoving] = useState<SettingName>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  const locked = busy || !online || !view.local
  const saved = (name: SettingName) => view.fields[name]!
  // A blank secret keeps the saved one. Clearing any other field removes it.
  const changes: SettingChanges = {}
  for (const name of group.fields) {
    const text = draft[name]?.trim()
    if (text === undefined || text === (saved(name).value ?? (name === "NETWORK_ADAPTER" ? "auto" : ""))) continue
    if (text) changes[name] = text
    else if (!settingField(name).secret) changes[name] = null
  }
  const changed = Object.keys(changes).length > 0

  async function run(action: () => Promise<string>) {
    if (locked) return
    setBusy(true)
    setResult(undefined)
    try { setResult({ ok: true, text: await action() }) }
    catch (error) { setResult({ ok: false, text: reason(error) }) }
    finally { setBusy(false) }
  }
  const send = async (values: SettingChanges) =>
    update(await request<SettingsView>(endpoint, { method: "POST", body: JSON.stringify({ values }) }))

  function submit(event: FormEvent) {
    event.preventDefault()
    const invalid = group.fields.filter(name => changes[name] && !settingField(name).pattern.test(changes[name]))
    setErrors(Object.fromEntries(invalid.map(name => [name, settingField(name).invalid])))
    if (!invalid.length && changed) void run(async () => {
      await send(changes)
      setDraft({})
      return "Configuração salva."
    })
  }

  // Connecting fills these in. The address appears once there is one to change.
  const shown = (name: SettingName) => !connectedFields.includes(name) && (name !== "WA_LIVE_DOMAIN" || saved(name).state !== "empty")
  const point = restaurantPoint(draft.RESTAURANT_POINT ?? view.fields.RESTAURANT_POINT?.value)
  const copying = group.id === "store" && (draft.STORE_COPY ?? view.fields.STORE_COPY?.value) === "on"
  // Only the installed version has the token. The store also works without an address, and then needs none.
  const needsToken = view.fields.CLOUDFLARE_TOKEN && view.fields.CLOUDFLARE_TOKEN.state !== "saved" && (["network", "couriers", "managers", "whatsapp-live"].includes(group.id) || (group.id === "store" && !!(draft.STORE_DOMAIN ?? view.fields.STORE_DOMAIN?.value)))
  return <section aria-label={group.title} className={managementPanel}>
    {group.id === "whatsapp-live" && <WhatsappConnection view={view} online={online} update={update} />}
    <form className={stack} onSubmit={submit} noValidate>
      {group.id === "whatsapp" && <Notice severity="warning">Demonstração. Use seu celular pessoal como telefone de teste, com +55 e DDD. O provedor pode receber outras conversas. Só há respostas reais com código do terminal. No teste de pedido, a OpenAI recebe o texto digitado e opções do cardápio. Use apenas dados fictícios. Pode haver cobrança. Para parar, envie PARAR ou remova a chave de resposta.</Notice>}
      {group.id === "restaurant" && <LocalMap areas={[]} points={point ? [point] : []} controls={!locked} mark={({ lat, lng }) => {
        if (locked) return
        // The map's center comes with every decimal. Six are about 10 cm.
        setDraft({ RESTAURANT_POINT: [lat, lng].map(n => Number(n.toFixed(6))).join(", ") })
        setErrors({})
        setResult(undefined)
      }} />}
      {group.fields.filter(shown).map(name => {
        const field = settingField(name), state = saved(name)
        if (name === "NETWORK_ADAPTER") {
          const value = draft[name] ?? state.value ?? "auto", { ways } = view.network
          const missing = value !== "auto" && !ways.some(way => way.name === value)
          return <ChoiceGroup key={name} label={field.label} disabled={locked} maxButtons={6} value={value}
            options={[["auto", "Automático", { detail: ways[0]?.address ?? (seeking ? "Procurando…" : "Sem rede") }],
              ...ways.map(way => [way.name, way.address, { detail: way.name }] as const),
              ...(missing ? [[value, seeking ? "Procurando…" : "Desconectado", { detail: value }] as const] : [])]}
            hint="Escolha o que começa igual ao endereço do roteador."
            change={next => {
              setDraft({ ...draft, [name]: next })
              setResult(undefined)
            }} />
        }
        if (field.choices) return <ChoiceGroup key={name} label={field.label} options={field.choices} disabled={locked}
          value={draft[name] ?? state.value ?? (state.state === "empty" ? field.initial : undefined) ?? ""} error={state.state === "unreadable" ? stateText(name, state) : undefined}
          change={value => {
            setDraft({ ...draft, [name]: value })
            setResult(undefined)
          }} />
        return <Field key={name} label={field.label} disabled={locked} error={!!errors[name] || state.state === "unreadable"}
          type={field.secret ? "password" : "text"} autoComplete={field.secret ? "new-password" : "off"}
          placeholder={field.secret && state.state === "saved" ? "••••••••••••" : undefined}
          input={{ inputMode: field.inputMode, maxLength: 512, autoCapitalize: "none", spellCheck: false }}
          hint={errors[name] ?? stateText(name, state)}
          value={draft[name] ?? state.value ?? ""}
          onChange={event => {
            setDraft({ ...draft, [name]: event.target.value })
            setErrors({ ...errors, [name]: undefined })
            setResult(undefined)
          }}
          action={field.secret && state.state !== "empty" && <Button type="button" color="error" disabled={locked}
            aria-label={"Remover " + field.label} onClick={() => setRemoving(name)}>Remover</Button>} />
      })}
      {group.id === "network" && <span>Ao salvar, você aceita os <a href="https://letsencrypt.org/repository/" target="_blank" rel="noreferrer">termos do Let’s Encrypt</a>, que emite o certificado.</span>}
      {group.id === "couriers" && <span>Nomes, telefones, endereços e valores das entregas passam pela Cloudflare.</span>}
      {group.id === "managers" && <span>Só abre depois do código por e-mail do Cloudflare Access e em telefones aprovados em <b>Dispositivos</b>. O que a pessoa vê passa pela Cloudflare. O passo a passo está na ajuda desta tela.</span>}
      {view.remote && (group.id === "managers" || group.id === "network" || group.id === "cloudflare") && <Notice severity="warning">Você está usando o endereço da gerência. Uma mudança errada aqui fecha o seu acesso, e só o computador do servidor o abre de novo.</Notice>}
      {group.id === "whatsapp-live" && <><Notice severity="warning">Ligado, ele responde clientes de verdade, registra pedidos na cozinha e gera cobrança na OpenAI e na Action Connect. Comece com o seu próprio número.</Notice>
        <span>Só recebe pedidos no horário publicado da loja online e com um caixa aberto. Fora disso, responde que o restaurante está fechado.</span>
        <span>A OpenAI recebe o que o cliente escreve, inclusive nome e endereço digitados, as últimas mensagens da conversa e o cardápio sem preços. Nunca recebe o telefone.</span></>}
      {group.id === "mercado-pago" && <><span>O Mercado Pago recebe o valor, o código do pedido e o e-mail do restaurante. Nenhum dado do cliente. O cartão é digitado só na página dele, nunca no Primos.</span>
        {view.fields.STORE_DOMAIN?.value && <span className="[overflow-wrap:anywhere]">Endereço para os avisos, evento Order: <b>https://{view.fields.STORE_DOMAIN.value}/api/store/notices/mercado-pago</b></span>}</>}
      {group.id === "store" && copying && <span>O cardápio e as fotos ficam copiados na Cloudflare. Pedidos só com este computador ligado.</span>}
      {group.id === "email" && <span>O e-mail do cliente e o código passam pela Resend.</span>}
      {group.id === "google" && <span>O Google recebe só o endereço: rua, número, bairro, cidade e CEP. Também consulta quando o atendente do WhatsApp não acha o número da casa no mapa local. Nunca recebe nome nem telefone.</span>}
      {group.id === "store-map" && <span>O Google recebe o endereço de internet do cliente e o trecho que ele vê no mapa. Use uma chave só para isto, limitada ao endereço da loja.</span>}
      {needsToken ? <Notice severity="warning" action={<Button type="button" onClick={() => open("cloudflare")}>Abrir Cloudflare</Button>}>Falta o token da Cloudflare.</Notice>
        : copying && saved("STORE_COPY").value !== "on" && view.fields.CLOUDFLARE_TOKEN && <Notice severity="info" action={<Button type="button" onClick={() => open("cloudflare")}>Ver permissões</Button>}>O token da Cloudflare precisa de mais permissões.</Notice>}
      {result?.text && <Notice severity={result.ok ? "success" : "error"}>{result.text}</Notice>}
      <div className="flex flex-wrap gap-3 max-[760px]:[&_button]:flex-1">
        <Button type="submit" variant="contained" color="primary" disabled={locked || !changed}>{busy ? "Aguarde…" : "Salvar"}</Button>
        {group.id === "whatsapp-live" && <Button type="button" disabled={locked || changed} onClick={() => void run(async () => {
          await request(endpoint + "/whatsapp-live/check", { method: "POST", body: "{}" })
          return "Conta conferida. Nada foi enviado."
        })}>Conferir conta</Button>}
        {group.id === "whatsapp" && <Button type="button" disabled={locked || changed} onClick={() => void run(async () => {
          await request(endpoint + "/whatsapp/check", { method: "POST" })
          return "Chave, conta e perfil conferidos."
        })}>Conferir conta</Button>}
        {group.id === "mercado-pago" && <Button type="button" disabled={locked || changed || saved("MERCADO_PAGO_TOKEN").state !== "saved"} onClick={() => void run(async () => {
          const { name } = await request<{ name: string }>(endpoint + "/mercado-pago/check", { method: "POST" })
          return "Conta conferida" + (name ? " · " + name : "") + "."
        })}>Conferir conta</Button>}
      </div>
    </form>
    {group.id === "cloudflare" && <TokenPermissions view={view} />}
    {group.id === "ai" && <AiDashboard local={view.local} refresh={view} locked={locked}
      disable={() => void run(async () => {
        await send({ PRIMOS_AI_MODE: "off" })
        setDraft(current => ({ ...current, PRIMOS_AI_MODE: "off" }))
        return "Assistência desligada."
      })} />}
    {group.id === "network" && <NetworkState network={view.network} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })} />}
    {group.id === "couriers" && <TunnelState open="Abra no telefone do entregador" tunnel={view.tunnel} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })} />}
    {group.id === "managers" && <TunnelState open="Abra no telefone do gerente" tunnel={view.managerTunnel} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })} />}
    {group.id === "whatsapp-live" && view.whatsappTunnel && <TunnelState open="" tunnel={view.whatsappTunnel} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })}><WebhookState webhook={view.whatsappWebhook} /></TunnelState>}
    {group.id === "store" && <TunnelState open="Endereço dos clientes" tunnel={view.storeTunnel} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })} />}
    {group.id === "store" && <CopyState copy={view.storeCopy} local={view.local} retry={() => void run(async () => {
      update(await request<SettingsView>(endpoint + "/network/retry", { method: "POST" }))
      return ""
    })} />}
    {removing && <Modal aria-labelledby="remove-setting" onCancel={() => setRemoving(undefined)}>
      <div className={reviewContent}>
        <Typography variant="h2" id="remove-setting">Remover {settingField(removing).label}?</Typography>
        <p>{group.title}</p>
        <div className="flex flex-wrap justify-end gap-3 max-[760px]:[&_button]:flex-1">
          <Button type="button" onClick={() => setRemoving(undefined)}>Cancelar</Button>
          <Button type="button" variant="contained" color="error" disabled={locked} onClick={() => {
            setRemoving(undefined)
            void run(async () => {
              await send({ [removing]: null })
              setDraft({ ...draft, [removing]: undefined })
              return "Configuração removida."
            })
          }}>Remover</Button>
        </div>
      </div>
    </Modal>}
  </section>
}

/** What the token must be allowed to do, and which of it this restaurant uses. */
function TokenPermissions({ view }: { view: SettingsView }) {
  return <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3">
    <Typography variant="h2" className="text-[1.2rem]">Permissões do token</Typography>
    {cloudflareUses.map(({ id, name, permissions, settings }) => {
      const used = settings.some(setting => { const { state, value } = view.fields[setting] ?? {}; return state === "saved" && value !== "off" })
      return <section key={id} aria-label={name} className="border-0 border-t border-solid border-rule pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b>{name}</b><span>{used ? "Em uso" : "Não usado"}</span></div>
        <ul className="m-0 list-disc pt-1 pl-5">{permissions.map(permission => <li key={permission}>{permission}</li>)}</ul>
      </section>
    })}
    <Button component="a" href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer" className="justify-self-start">Abrir tokens na Cloudflare</Button>
  </div>
}

function NetworkState({ network, local, retry }: { network: NetworkStatus; local: boolean; retry: () => void }) {
  if (network.phase === "off") return null
  return <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3">
    {network.phase === "working" && <Loading row>Preparando o endereço. Leva cerca de um minuto…</Loading>}
    {network.problem && <Notice severity={network.origin ? "warning" : "error"}
      action={local && <Button onClick={retry}>Tentar de novo</Button>}>{network.problem}</Notice>}
    {network.origin && <>
      <Notice severity="success">Abra nas outras telas: <b>{network.origin}</b></Notice>
      <div>
        <div className={managementRow}><span>Certificado válido até</span><b>{new Date(network.expiresAt!).toLocaleDateString("pt-BR")}</b></div>
      </div>
    </>}
  </div>
}

function TunnelState({ tunnel, local, open, retry, children }: { tunnel: TunnelStatus; local: boolean; open: string; retry: () => void; /** Shown in place of the address. */ children?: ReactNode }) {
  if (tunnel.phase === "off") return null
  return <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3">
    {tunnel.phase === "working" && <Loading row>Conectando à Cloudflare…</Loading>}
    {tunnel.problem && <Notice severity={tunnel.origin ? "warning" : "error"}
      action={local && <Button onClick={retry}>Tentar de novo</Button>}>{tunnel.problem}</Notice>}
    {tunnel.origin && (children ?? <Notice severity="success">{open}: <b className="[overflow-wrap:anywhere]">{tunnel.origin}</b></Notice>)}
  </div>
}

/** Whether the provider's notices really arrive, which an open tunnel does not prove. */
function WebhookState({ webhook }: { webhook: SettingsView["whatsappWebhook"] }) {
  if (!webhook || webhook.phase === "off" || webhook.phase === "working") return <Loading row>Conferindo os avisos da Action Connect…</Loading>
  if (webhook.phase === "failed") return <Notice severity="error">{webhook.problem}</Notice>
  return <Notice severity="success">{webhook.heardAt ? "Avisos chegando. Último em " + when(webhook.heardAt) + "." : "Webhook cadastrado. Nenhum aviso chegou ainda."}</Notice>
}

/** The copy of the menu for when this computer is off. */
function CopyState({ copy, local, retry }: { copy: CopyStatus; local: boolean; retry: () => void }) {
  if (copy.phase === "off" && !copy.problem) return null
  return <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3">
    {copy.phase === "working" && <Loading row>Copiando o cardápio para a Cloudflare…</Loading>}
    {copy.problem && <Notice severity={copy.at ? "warning" : "error"} action={local && <Button onClick={retry}>Tentar de novo</Button>}>{copy.problem}</Notice>}
    {copy.at && <div className={managementRow}><span>Cópia do cardápio conferida em</span><b>{when(copy.at)}</b></div>}
  </div>
}

/** Every service this computer has, by purpose, with where each one stands. */
function Services({ view, open }: { view: SettingsView; open: (service: ServiceId) => void }) {
  const areas = settingAreas.map(area => ({ name: area.name, services: settingGroups.filter(g => area.services.some(s => s.id === g.id) && g.fields.every(name => view.fields[name])) })).filter(area => area.services.length)
  return <div role="group" aria-label="Integrações" className="grid grid-cols-2 items-start gap-[18px] max-[760px]:grid-cols-1 max-[760px]:gap-3">
    {areas.map(area => <section key={area.name} aria-label={area.name} className={card}>
      <Typography variant="h2" className="px-3.5 pb-1 text-[1.2rem]">{area.name}</Typography>
      {area.services.map(({ id, title }) => {
        const { text, warn } = serviceState(id, view)
        return <Entry key={id} label={title} className="min-h-[62px]" detail={warn ? undefined : text} note={warn ? text : undefined} open={() => open(id)} />
      })}
    </section>)}
  </div>
}

/** Integrações: the list of services, or the page of one. It stays mounted between them, so only the first one loads. */
export default function SettingsPanel({ service, open, online, refresh }: { service?: ServiceId; open: (service: ServiceId) => void; online: boolean; refresh: number }) {
  const [view, setView] = useState<SettingsView>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    request<SettingsView>(endpoint, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return
      setView(result)
      setFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [online, refresh])
  // Windows takes a second or two to list its addresses, so only the page that shows them asks, and nothing waits for it.
  const [asked, setAsked] = useState<number>()
  const listing = online && service === "network" && !!view?.fields.NETWORK_ADAPTER
  useEffect(() => {
    if (!listing) return
    const controller = new AbortController()
    request<Pick<NetworkStatus, "ways">>(endpoint + "/network", { signal: controller.signal }).then(({ ways }) => {
      if (!controller.signal.aborted) setView(current => current && { ...current, network: { ...current.network, ways } })
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) setAsked(refresh) })
    return () => controller.abort()
  }, [listing, refresh])
  // The certificate takes about a minute. Follow it without another tap.
  const working = online && (view?.network.phase === "working" || view?.tunnel.phase === "working" || view?.managerTunnel.phase === "working" || view?.storeTunnel.phase === "working" || view?.storeCopy.phase === "working" || view?.whatsappTunnel?.phase === "working" || (view?.whatsappTunnel?.phase === "ready" && view.whatsappWebhook?.phase !== "ready" && view.whatsappWebhook?.phase !== "failed"))
  useEffect(() => {
    if (!working) return
    const timer = window.setInterval(() => {
      void request<SettingsView>(endpoint).then(({ network, tunnel, managerTunnel, storeTunnel, storeCopy, whatsappTunnel, whatsappWebhook }) => setView(current => current && { ...current, network, tunnel, managerTunnel, storeTunnel, storeCopy, whatsappTunnel, whatsappWebhook })).catch(() => {})
    }, 3000)
    return () => window.clearInterval(timer)
  }, [working])
  const group = settingGroups.find(({ id, fields }) => id === service && view && fields.every(name => view.fields[name]))
  return <div className={`grid grid-cols-[minmax(0,1fr)] gap-5 ${service ? "max-w-[720px]" : ""}`}>
    {failed && <Notice severity="error">Falha ao carregar as integrações. Toque em Atualizar painel.</Notice>}
    {!view && !failed && online && <Loading page>Carregando integrações…</Loading>}
    {view && !view.local && <Notice severity="warning">Altere as integrações no computador do servidor.</Notice>}
    {view && !service && <Services view={view} open={open} />}
    {view && group && <Group key={group.id} group={group} view={view} online={online} seeking={listing && asked !== refresh} update={setView} open={open} />}
    {view && service && !group && <Notice severity="info">Este serviço não existe neste computador.</Notice>}
  </div>
}
