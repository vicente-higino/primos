import { useCallback, useId, useRef, type DialogHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react"
import { openDialog } from "./dialog"
import { useBackCancels } from "./navigation"
import Button, { type ButtonProps } from "@mui/material/Button"
import Typography from "@mui/material/Typography"
import NativeSelect, { type NativeSelectProps } from "@mui/material/NativeSelect"
import OutlinedInput, { type OutlinedInputProps } from "@mui/material/OutlinedInput"

export function Brand({ className = "text-[1.4rem]" }: { className?: string }) {
  return <strong className={`font-brand font-black tracking-[-.06em] ${className}`}>PRIMOS<span className="text-accent">.</span></strong>
}

const labelClass = "col-span-full text-[.94rem] font-semibold"

type Shell = {
  label: ReactNode
  hint?: ReactNode
  /** A control placed beside the field, such as a show-password button. */
  action?: ReactNode
  className?: string
}

function FieldShell({ id, label, hint, hintId, action, className = "", error = false, children }: Shell & { id: string, hintId: string, error?: boolean, children: ReactNode }) {
  return <div data-missing={error || undefined} className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 ${className}`}>
    <label htmlFor={id} className={labelClass}>{label}</label>
    <div className={action ? "min-w-0" : "col-span-full min-w-0"}>{children}</div>
    {action}
    {hint && <small id={hintId} className={`col-span-full ${error ? "text-danger" : "text-muted"}`}>{hint}</small>}
  </div>
}

type FieldProps = Shell & Omit<OutlinedInputProps, "slotProps" | "className"> & {
  /** Attributes for the native input element, such as inputMode or enterKeyHint. */
  input?: InputHTMLAttributes<HTMLInputElement> & { className?: string }
}

/** A labelled text field with the label above it, sized for touch. */
export function Field({ label, hint, action, className, id, input, error, ...props }: FieldProps) {
  const fallback = useId()
  const inputId = id ?? fallback
  const hintId = `${inputId}-hint`
  return <FieldShell id={inputId} hintId={hintId} label={label} hint={hint} action={action} className={className} error={error}>
    <OutlinedInput id={inputId} fullWidth error={error} {...props}
      slotProps={{ input: { ...input, "aria-describedby": hint ? hintId : undefined } }} />
  </FieldShell>
}

type SelectFieldProps = Shell & Omit<NativeSelectProps, "input" | "className" | "id"> & { id?: string }

export type ChoiceOption<T extends string> = readonly [value: T, label: string, extra?: { detail?: string; disabled?: boolean; tone?: keyof typeof pressedTones }]
// Shared selected backgrounds for choice and filter buttons.
const pressedTones = {
  neutral: "aria-pressed:border-pressed aria-pressed:bg-pressed",
  ok: "aria-pressed:border-ok aria-pressed:bg-ok",
  danger: "aria-pressed:border-danger aria-pressed:bg-danger",
  warning: "aria-pressed:border-warning aria-pressed:bg-warning",
  new: "aria-pressed:border-new aria-pressed:bg-new",
  info: "aria-pressed:border-info aria-pressed:bg-info",
  muted: "aria-pressed:border-muted aria-pressed:bg-muted",
}

/**
 * A short set of mutually exclusive options as large tap targets, all visible at once.
 * Use it instead of a select for about two to six options that operators change often.
 * With maxButtons, longer lists (couriers, areas, flavours) fall back to a native select.
 * Keep SelectField for long or open-ended lists and settings changed rarely.
 */
export function ChoiceGroup<T extends string>({ label, options, value, change, disabled, hint, placeholder, maxButtons = Infinity, compact, error, className = "" }: {
  label: string; options: readonly ChoiceOption<T>[]; value: T | ""; change: (value: T) => void
  disabled?: boolean; hint?: ReactNode; maxButtons?: number; className?: string
  /** A missing required choice: shown in red in place of the hint, with the label and buttons outlined. */
  error?: string
  /** Narrower buttons, so four short options share one row on a phone. */
  compact?: boolean
  /** Select fallback only: the prompt shown while nothing is chosen. */
  placeholder?: string
}) {
  const labelId = useId()
  if (options.length > maxButtons) return <SelectField label={label} value={value} disabled={disabled} hint={error || hint} error={!!error} className={className}
    onChange={event => change(event.target.value as T)}>
    {!options.some(([option]) => option === value) && <option value="" disabled>{placeholder ?? "Escolha uma opção"}</option>}
    {options.map(([option, text, extra]) => <option key={option} value={option} disabled={extra?.disabled}>
      {text}{extra?.detail ? " · " + extra.detail : ""}</option>)}
  </SelectField>
  const errorId = labelId + "-error"
  return <div role="group" aria-labelledby={labelId} aria-describedby={error ? errorId : undefined} data-missing={error ? true : undefined}
    className={`grid min-w-0 gap-1.5 ${className}`}>
    <span id={labelId} className={`${labelClass} ${error ? "text-danger" : ""}`}>{label}</span>
    <div className={`flex flex-wrap gap-2 [&>button]:min-h-12 ${error ? "[&>button:enabled]:border-danger [&>button:enabled]:shadow-[inset_0_0_0_1px_var(--color-danger)]" : ""} ${compact ? "[&>button]:flex-[1_1_64px] [&>button]:px-1.5" : "[&>button]:flex-[1_1_96px] [&>button]:px-3"}`}>
      {options.map(([option, text, extra]) => <Button type="button" key={option} disabled={disabled || extra?.disabled}
        aria-pressed={value === option}
        className={`flex-col gap-0 normal-case leading-tight [overflow-wrap:break-word] ${pressedTones[extra?.tone ?? "neutral"]} aria-pressed:text-white disabled:aria-pressed:opacity-100 disabled:aria-pressed:text-white!`}
        onClick={() => { if (value !== option) change(option) }}>
        <span>{text}</span>{extra?.detail && <small className="font-normal text-inherit!">{extra.detail}</small>}
      </Button>)}
    </div>
    {error ? <small id={errorId} className="font-semibold text-danger">{error}</small> : hint && <small className="text-muted">{hint}</small>}
  </div>
}

/** A labelled native select: the platform picker works best on phones and cashier screens. */
export function SelectField({ label, hint, action, className, id, children, ...props }: SelectFieldProps) {
  const fallback = useId()
  const selectId = id ?? fallback
  const hintId = `${selectId}-hint`
  return <FieldShell id={selectId} hintId={hintId} label={label} hint={hint} action={action} className={className} error={props.error}>
    <NativeSelect fullWidth variant="outlined" input={<OutlinedInput />} {...props}
      inputProps={{ ...props.inputProps, id: selectId, "aria-describedby": hint ? hintId : undefined }}>
      {children}
    </NativeSelect>
  </FieldShell>
}

/** Full-height centred layout for first run, sign-in and loading screens. */
export function ScreenCard({ children, header }: { children: ReactNode, header?: ReactNode }) {
  return <main className="grid min-h-dvh grid-cols-[minmax(0,1fr)] place-items-center bg-white p-[clamp(14px,4vw,28px)] short:items-start">
    <section className="w-[min(100%,420px)] min-w-0">
      {header && <header className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b-2 border-current pb-[18px] short:mb-3 short:pb-2.5">
        {header}
      </header>}
      {children}
    </section>
  </main>
}

/** Page title with its actions. Actions sit to the right and wrap below on narrow screens. */
export function PageHeading({ title, help, children, className = "" }: { title: ReactNode, /** The screen's HelpButton, beside the title. */ help?: ReactNode, children?: ReactNode, className?: string }) {
  return <div className={`mb-[22px] flex min-h-12 flex-wrap items-center justify-between gap-3 max-[660px]:mb-3.5 ${className}`}>
    <div data-title className="mr-auto flex min-w-0 items-center gap-1"><Typography variant="h1" className="min-w-0">{title}</Typography>{help}</div>
    {children}
  </div>
}

/** A row of toggle buttons that filter or switch a list. */
export function FilterGroup({ label, className = "", children }: { label?: string, className?: string, children: ReactNode }) {
  return <div role="group" aria-label={label} className={`flex flex-wrap gap-2 ${className}`}>{children}</div>
}

export function FilterButton({ pressed, count, tone = "neutral", className = "", children, ...props }: Omit<ButtonProps, "aria-pressed"> & { pressed: boolean, count?: number, tone?: keyof typeof pressedTones }) {
  return <Button aria-pressed={pressed} {...props}
    className={`${pressedTones[tone]} aria-pressed:text-white max-[660px]:flex-auto max-[660px]:px-2.5 max-[660px]:text-[.9rem] ${className}`}>
    {children}{count !== undefined && <b className="ml-1.5">{count}</b>}
  </Button>
}

/** Muted one-line counts under a heading. */
export function Summary({ className = "", children }: { className?: string, children: ReactNode }) {
  return <div className={`flex flex-wrap items-center gap-x-5 gap-y-1.5 py-4 text-[.9rem] text-muted ${className}`}>{children}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p role="status" className="col-span-full py-12 text-center">{children}</p>
}

/**
 * Something being fetched: a turning wheel, centred, with a short line that says what.
 * `page` centres it in an empty screen. `row` keeps it on one line, for forms, lists and data that stays while it reloads.
 */
export function Loading({ children, page, row, className = "" }: { children: ReactNode; page?: boolean; row?: boolean; className?: string }) {
  // It appears after a moment, so a quick answer from the local server does not flash.
  return <div role="status" className={`col-span-full flex w-full animate-[loading-in_.2s_.15s_both] items-center justify-center gap-3 text-center text-muted ${row ? "py-2" : "flex-col py-10"} ${page ? "min-h-[55dvh]" : ""} ${className}`}>
    <span aria-hidden="true" className={`shrink-0 animate-spin rounded-full border-solid border-rule border-t-accent motion-reduce:[animation-duration:3s] ${row ? "size-5 border-[3px]" : "size-10 border-4"}`} />
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </div>
}

type ModalProps = Omit<DialogHTMLAttributes<HTMLDialogElement>, "ref" | "className" | "open"> & {
  /** card: centred and padded. workspace: full screen. panel: no padding, for dialogs with their own header and footer. */
  variant?: "card" | "workspace" | "panel"
  className?: string
}

// Focus rings sit inside the dialog so its scroll edges do not clip them.
const modalBase = "overscroll-contain border-none text-inherit backdrop:bg-[#17221988] [&_.Mui-focusVisible]:outline-offset-[-3px]"
// Preflight zeroes margins; modal dialogs need margin: auto to sit in the centre of the screen.
const modalVariants = {
  card: "m-auto max-h-[min(94dvh,var(--visible-height,100dvh))] w-[min(520px,95vw)] scroll-py-3 rounded-[10px] p-[22px] max-[660px]:p-4",
  workspace: "m-0 h-[var(--visible-height,100dvh)] max-h-none w-full max-w-none overflow-hidden rounded-none p-0",
  panel: "m-auto rounded-[10px] p-0",
}

/**
 * Native modal dialog. openDialog keeps fields visible above the on-screen keyboard and
 * closes on a backdrop tap; Escape and Back fire onCancel.
 * The browser sends Escape only to the topmost dialog, but React would pass its cancel event on to a dialog
 * that contains this one and close that too; it stops here.
 */
export function Modal({ variant = "card", className = "", children, onCancel, onClose, ...props }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  // Back (touch gesture, mouse button, Alt+←) cancels the dialog like Escape.
  useBackCancels(dialog)
  const attach = useCallback((element: HTMLDialogElement | null) => {
    dialog.current = element
    return openDialog(element)
  }, [])
  return <dialog ref={attach} {...props} onCancel={event => { event.stopPropagation(); onCancel?.(event) }}
    // The close event comes after the fact. React development mode detaches and reattaches the ref, so openDialog
    // closes and reopens the dialog at once; its late close event finds the dialog open again and is not a real close.
    onClose={event => { if (!event.currentTarget.open) onClose?.(event) }}
    className={`${modalBase} ${modalVariants[variant]} ${className}`}>
    {children}
  </dialog>
}

/** Close button for a dialog heading. */
export function CloseButton({ label = "Fechar", ...props }: Omit<ButtonProps, "children"> & { label?: string }) {
  return <Button type="button" aria-label={label} {...props} className={`text-[1.4rem] leading-none ${props.className ?? ""}`}>×</Button>
}

/** − count + stepper with 48 px buttons. */
export function Stepper({ value, name, decrease, increase, canDecrease = true, canIncrease = true, decreaseLabel, increaseLabel, className = "" }: {
  value: number, name: string, decrease: () => void, increase: () => void, canDecrease?: boolean, canIncrease?: boolean
  decreaseLabel?: string, increaseLabel?: string, className?: string
}) {
  return <div className={`flex items-center gap-3 ${className}`}>
    <Button type="button" className="w-12 p-0 text-[1.25rem]" disabled={!canDecrease} aria-label={decreaseLabel ?? "Diminuir " + name} onClick={decrease}>−</Button>
    <span className="min-w-[2ch] text-center">{value}</span>
    <Button type="button" className="w-12 p-0 text-[1.25rem]" disabled={!canIncrease} aria-label={increaseLabel ?? "Aumentar " + name} onClick={increase}>+</Button>
  </div>
}

/** Native select without a visible label, named by aria-label. */
export function PlainSelect({ label, className = "", children, ...props }: Omit<NativeSelectProps, "input" | "className"> & { label: string, className?: string }) {
  return <NativeSelect variant="outlined" input={<OutlinedInput />} className={className} {...props}
    inputProps={{ ...props.inputProps, "aria-label": label }}>
    {children}
  </NativeSelect>
}

/** Text or number input without a visible label, named by aria-label. */
export function PlainInput({ label, input, ...props }: Omit<OutlinedInputProps, "slotProps"> & {
  label: string
  input?: InputHTMLAttributes<HTMLInputElement>
}) {
  return <OutlinedInput {...props} slotProps={{ input: { ...input, "aria-label": label } }} />
}
