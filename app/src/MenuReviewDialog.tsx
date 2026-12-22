import { useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import type { MenuReview, ReviewProduct } from "./menuChanges"
import { Notice } from "./Shell"
import { modalHeading, summaryClass } from "./styles"
import { CloseButton, Modal } from "./ui"

const heading = "m-0 text-[1.05rem] font-bold"

/** Panel dialog with a fixed heading and footer around a scrolling body. */
export function MenuDialog({ title, busy, close, footer, children }: { title: string; busy: boolean; close: () => void; footer?: ReactNode; children: ReactNode }) {
  return <Modal variant="panel" aria-label={title} onCancel={event => { if (busy) event.preventDefault(); else close() }}
    className="max-h-[min(96dvh,var(--visible-height,100dvh))] w-[min(720px,96vw)] overflow-hidden max-[660px]:h-[var(--visible-height,100dvh)] max-[660px]:max-h-none max-[660px]:w-full max-[660px]:max-w-none max-[660px]:rounded-none">
    <div className="grid h-full max-h-[inherit] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]">
      <div className={`${modalHeading} border-0 border-b border-solid border-rule px-[18px] py-2 max-[660px]:px-3`}>
        <Typography variant="h2">{title}</Typography>
        <CloseButton disabled={busy} onClick={close} />
      </div>
      <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto overscroll-contain px-[18px] py-4 [overflow-wrap:anywhere] max-[660px]:px-3">{children}</div>
      {footer ? <div className="flex flex-wrap justify-end gap-3 border-0 border-t border-solid border-rule px-[18px] py-2 max-[660px]:px-3 max-[660px]:[&>button]:flex-1">{footer}</div> : <span />}
    </div>
  </Modal>
}

function Products({ title, products }: { title: string; products: ReviewProduct[] }) {
  // Long imports open in steps, so a phone never draws thousands of rows at once.
  const [shown, setShown] = useState(50)
  if (!products.length) return null
  return <section aria-label={title}>
    <h3 className={heading}>{title} · {products.length}</h3>
    <ul className="m-0 list-none p-0">
      {products.slice(0, shown).map(product => <li key={product.id} className="border-0 border-b border-solid border-rule py-3">
        <strong>{product.name}</strong>
        <dl className="m-0 mt-1 grid gap-1">
          {product.changes.map((change, i) => <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="text-muted">{change.label}{change.from === undefined && !product.added && <b className="ml-1.5 text-ok">novo</b>}</dt>
            <dd className="m-0">{change.from !== undefined && <><del className="text-muted">{change.from}</del>{" → "}</>}<b>{change.to}</b></dd>
          </div>)}
        </dl>
      </li>)}
    </ul>
    {products.length > shown && <Button type="button" className="mt-3" onClick={() => setShown(shown + 100)}>Mostrar mais {Math.min(100, products.length - shown)}</Button>}
  </section>
}

/** What would change, before anything is published. */
export function MenuReviewList({ review }: { review: MenuReview }) {
  const { products, problems, sheet } = review
  return <>
    {sheet && <p role="status" className="m-0 font-semibold">
      {[["Novas", sheet.added], ["Alteradas", sheet.updated], ["Sem alteração", sheet.same.length], ["Problemas", problems.length]].map(([name, value]) => `${name}: ${value}`).join(" · ")}</p>}
    {problems.length > 0 && <section aria-label="Problemas">
      <h3 className={`${heading} text-danger`}>Problemas · {problems.length}</h3>
      <ul className="m-0 grid list-none gap-2 p-0 pt-2">
        {problems.slice(0, 100).map((problem, i) => <li key={i}><b>{[problem.line && "Linha " + problem.line, problem.product].filter(Boolean).join(" · ")}</b>{(problem.line || problem.product) && " · "}{problem.message}</li>)}
        {problems.length > 100 && <li>Mais {problems.length - 100}</li>}
      </ul>
    </section>}
    {sheet?.notices.map(text => <Notice key={text} severity="warning">{text}</Notice>)}
    <Products title="Produtos novos" products={products.filter(p => p.added)} />
    <Products title="Alterações" products={products.filter(p => !p.added && !p.linked)} />
    <Products title="Também mudam, por vínculo" products={products.filter(p => p.linked)} />
    {!products.length && !problems.length && <p role="status" className="m-0">Nada para alterar.</p>}
    {!!sheet?.same.length && <details>
      <summary className={summaryClass}>Sem alteração · {sheet.same.length}</summary>
      <ul className="m-0 list-none p-0">{sheet.same.slice(0, 200).map((name, i) => <li key={i} className="py-1">{name}</li>)}
        {sheet.same.length > 200 && <li className="py-1">Mais {sheet.same.length - 200}</li>}</ul>
    </details>}
  </>
}
