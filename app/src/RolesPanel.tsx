import { useState } from "react"
import Button from "@mui/material/Button"
import Checkbox from "@mui/material/Checkbox"
import Typography from "@mui/material/Typography"
import { changeAccess } from "./api"
import type { ManagementCommand, ManagerData, RoleSummary } from "./manager"
import { areas, catalog, permissionList, type Permission } from "./permissions"
import { matchesAll, searchTerms } from "./search"
import SearchField from "./SearchField"
import { Notice } from "./Shell"
import { Field, Modal } from "./ui"
import { checkLabel, managementPanel, managementRow, rowActions } from "./styles"

type Props = { data: ManagerData; roleId: number; online: boolean; refresh: () => void }
type Draft = { id?: number; version?: number; name: string; permissions: Permission[] }

const sensitive = permissionList.filter(p => "sensitive" in catalog[p] && catalog[p].sensitive)
const outsideQueue: Permission[] = ["stock.manage", "menu.edit", "delivery.dispatch", "cash.operate"]

function Editor({ draft, original, online, close, saved }: {
  draft: Draft; original?: RoleSummary; online: boolean; close: () => void; saved: () => void
}) {
  const [name, setName] = useState(draft.name)
  const [granted, setGranted] = useState<Permission[]>(draft.permissions)
  const [reviewed, setReviewed] = useState(false)
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const before = original?.permissions ?? []
  const added = granted.filter(p => !before.includes(p))
  const removed = before.filter(p => !granted.includes(p))
  const risky = added.filter(p => sensitive.includes(p))
  const queueless = !granted.includes("orders.view") && granted.some(p => outsideQueue.includes(p))
  const terms = searchTerms(search)
  const groups = (Object.keys(areas) as (keyof typeof areas)[]).map(area => ({ area, permissions: permissionList.filter(p => {
    const entry = catalog[p]
    return entry.area === area && matchesAll([entry.label, entry.description, areas[area].label, sensitive.includes(p) && "Sensível"], terms)
  }) })).filter(group => group.permissions.length > 0)
  const changed = !original || name.trim() !== original.name || added.length > 0 || removed.length > 0

  function toggle(permissions: Permission[], on: boolean) {
    setReviewed(false)
    setGranted(permissionList.filter(p => permissions.includes(p) ? on : granted.includes(p)))
  }
  async function save() {
    if (busy || !online) return
    setBusy(true)
    setError("")
    const command: ManagementCommand = draft.id !== undefined && draft.version !== undefined
      ? { action: "updateRole", id: draft.id, version: draft.version, name: name.trim(), permissions: granted }
      : { action: "createRole", name: name.trim(), permissions: granted }
    try {
      await changeAccess(command)
      saved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a função.")
      setBusy(false)
    }
  }

  return <Modal variant="panel" aria-labelledby="role-title" onCancel={e => busy ? e.preventDefault() : close()}
    className="h-[min(920px,var(--visible-height,100dvh))] max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(680px,96vw)] overflow-hidden max-[660px]:max-h-[var(--visible-height,100dvh)] max-[660px]:w-full max-[660px]:rounded-none">
    {/* On short screens the heading scrolls away, leaving the room to the permissions. */}
    <form className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] short:block short:overflow-y-auto short:overscroll-contain short:scroll-pb-36" onSubmit={e => { e.preventDefault(); void save() }}
      onKeyDown={e => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault() }}>
      <div className="flex items-center justify-between gap-3 border-0 border-b border-solid border-rule px-[18px] py-2 max-[660px]:px-3">
        <Typography variant="h2" id="role-title">{draft.id !== undefined ? "Editar função" : "Nova função"}</Typography>
        <Button className="text-[1.4rem] leading-none" type="button" aria-label="Fechar" disabled={busy} onClick={close}>×</Button>
      </div>
      <div className="grid min-h-0 content-start gap-4 overflow-y-auto overscroll-contain px-[18px] py-3.5 scroll-p-3 scroll-pt-24 max-[660px]:p-3 max-[660px]:scroll-pt-24 short:overflow-visible">
        <Field label="Nome da função" required value={name} placeholder="Ex.: Caixa noturno" input={{ maxLength: 40 }}
          onChange={e => setName(e.target.value)} />
        <SearchField className="sticky -top-3.5 z-10 bg-white py-2 max-[660px]:-top-3 short:static short:py-0" label="Buscar permissão" value={search} update={setSearch}
          onKey={e => { if (e.key === "Escape" && search) { e.preventDefault(); setSearch("") } }} />
        {groups.length === 0 && <p role="status" className="text-muted">Nenhuma permissão encontrada.</p>}
        {groups.map(({ area, permissions }) => {
          const all = permissions.every(p => granted.includes(p))
          const action = (all ? "Desmarcar " : "Marcar ") + (terms.length > 0 ? "encontradas" : "tudo")
          return <fieldset key={area} aria-labelledby={area + "-area"} aria-describedby={area + "-area-description"} className="m-0 grid min-w-0 gap-1 border-0 border-t border-solid border-rule p-0 pt-3">
          <div className="mb-1 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <b id={area + "-area"}>{areas[area].label}</b>
              <span id={area + "-area-description"} className="block text-[.94rem] text-muted">{areas[area].description}</span>
            </div>
            <Button className="shrink-0" type="button" aria-label={action + " em " + areas[area].label} onClick={() => toggle(permissions, !all)}>{action}</Button>
          </div>
          {permissions.map(permission => {
            const entry = catalog[permission]
            return <label key={permission} className={`${checkLabel} items-start py-1`}>
              <Checkbox color="success" checked={granted.includes(permission)} onChange={e => toggle([permission], e.target.checked)}
                slotProps={{ input: { "aria-labelledby": permission + "-label", "aria-describedby": permission + "-description" } }} />
              <span className="min-w-0 pt-2.5 pb-1">
                <span id={permission + "-label"}><b>{entry.label}</b>{"sensitive" in entry && entry.sensitive && <span className="ml-2 text-[.85rem] font-semibold text-danger">Sensível</span>}</span>
                <span id={permission + "-description"} className="block text-[.94rem] text-muted max-[660px]:short:line-clamp-1">{entry.description}</span>
              </span>
            </label>
          })}
        </fieldset>
        })}
      </div>
      <div className="grid gap-2 short:sticky short:bottom-0 short:z-10 short:bg-white border-0 border-t border-solid border-rule px-[18px] py-2.5 max-[660px]:px-3">
        {/* Long lists scroll here, so the save button stays in view. */}
        {(queueless || risky.length > 0 || added.length > 0 || removed.length > 0 || error) && <div className="grid max-h-[25dvh] gap-2 overflow-auto [overflow-anchor:none]">
        {queueless && <p className="text-[.94rem] text-warning">Caixa, Entregas, Cardápio e Estoque também exigem “Ver pedidos e clientes”.</p>}
        {risky.length > 0 && <label className={`${checkLabel} items-start`}>
          <Checkbox color="error" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
          <span className="py-2.5">Confirmo que esta função pode: <b>{risky.map(p => catalog[p].label).join(", ")}</b>.</span>
        </label>}
        {original && (added.length > 0 || removed.length > 0) && <p className="text-[.94rem]">
          {added.length > 0 && <>Adicionar: <b>{added.map(p => catalog[p].label).join(", ")}</b>. </>}
          {removed.length > 0 && <>Remover: <b>{removed.map(p => catalog[p].label).join(", ")}</b>.</>}
        </p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        </div>}
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted">{granted.length} de {permissionList.length} permissões</span>
          <Button type="submit" variant="contained" color="primary"
            disabled={busy || !online || !changed || name.trim().length < 2 || (risky.length > 0 && !reviewed)}>
            {busy ? "Salvando…" : "Salvar função"}
          </Button>
        </div>
      </div>
    </form>
  </Modal>
}

export default function RolesPanel({ data, roleId, online, refresh }: Props) {
  const [editing, setEditing] = useState<{ draft: Draft; original?: RoleSummary }>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const roles = data.roles ?? []

  async function run(command: ManagementCommand) {
    if (busy || !online) return
    setBusy(true)
    setError("")
    try {
      await changeAccess(command)
      refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a alteração.")
    } finally { setBusy(false) }
  }

  return <section className={managementPanel}>
    <div className={managementRow}>
      <Typography variant="h2">Funções e permissões</Typography>
      <Button variant="contained" color="primary" disabled={!online || roles.length >= 30}
        onClick={() => setEditing({ draft: { name: "", permissions: ["orders.view"] } })}>Nova função</Button>
    </div>
    {error && <Notice severity="error">{error}</Notice>}
    {roles.map(role => {
      const own = role.id === roleId
      return <div key={role.id} className={`${managementRow} border-t`}>
        <div>
          <b>{role.name}{role.archived && " · Arquivada"}{own && " · Sua função"}</b>
          <small>{role.system ? "Todas as permissões · fixa" : role.permissions.length + " de " + permissionList.length + " permissões"}
            {" · "}{role.accounts} {role.accounts === 1 ? "conta" : "contas"}</small>
        </div>
        <div className={rowActions}>
          {!role.system && !own && <Button disabled={!online || busy}
            onClick={() => setEditing({ draft: { id: role.id, version: role.version, name: role.name, permissions: role.permissions }, original: role })}>Editar</Button>}
          <Button disabled={!online || busy || roles.length >= 30}
            onClick={() => setEditing({ draft: { name: ("Cópia de " + role.name).slice(0, 40), permissions: role.permissions } })}>Duplicar</Button>
          {!role.system && !own && <Button disabled={!online || busy}
            onClick={() => void run({ action: "archiveRole", id: role.id, version: role.version, archived: !role.archived })}>
            {role.archived ? "Reativar" : "Arquivar"}</Button>}
          {!role.system && !own && role.accounts === 0 && <Button color="error" className="ms-2 max-[760px]:ms-0 max-[760px]:mt-1.5"
            disabled={!online || busy} onClick={() => {
              if (window.confirm("Excluir a função “" + role.name + "”? Esta ação não pode ser desfeita."))
                void run({ action: "deleteRole", id: role.id, version: role.version })
            }}>Excluir</Button>}
        </div>
      </div>
    })}
    {editing && <Editor draft={editing.draft} original={editing.original} online={online}
      close={() => setEditing(undefined)} saved={() => { setEditing(undefined); refresh() }} />}
  </section>
}
