import { useId, type InputHTMLAttributes, type ReactNode } from "react"
import NativeSelect, { type NativeSelectProps } from "@mui/material/NativeSelect"
import OutlinedInput, { type OutlinedInputProps } from "@mui/material/OutlinedInput"

export function Brand({ className = "" }: { className?: string }) {
  return <strong className={`font-brand text-[1.4rem] font-black tracking-[-.06em] ${className}`}>PRIMOS<span className="text-accent">.</span></strong>
}

const labelClass = "col-span-full text-[.94rem] font-semibold"

type Shell = {
  label: ReactNode
  hint?: ReactNode
  /** A control placed beside the field, such as a show-password button. */
  action?: ReactNode
  className?: string
}

function FieldShell({ id, label, hint, hintId, action, className = "", children }: Shell & { id: string, hintId: string, children: ReactNode }) {
  return <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 ${className}`}>
    <label htmlFor={id} className={labelClass}>{label}</label>
    <div className={action ? "min-w-0" : "col-span-full min-w-0"}>{children}</div>
    {action}
    {hint && <small id={hintId} className="col-span-full text-muted">{hint}</small>}
  </div>
}

type FieldProps = Shell & Omit<OutlinedInputProps, "slotProps" | "className"> & {
  /** Attributes for the native input element, such as inputMode or enterKeyHint. */
  input?: InputHTMLAttributes<HTMLInputElement> & { className?: string }
}

/** A labelled text field with the label above it, sized for touch. */
export function Field({ label, hint, action, className, id, input, ...props }: FieldProps) {
  const fallback = useId()
  const inputId = id ?? fallback
  const hintId = `${inputId}-hint`
  return <FieldShell id={inputId} hintId={hintId} label={label} hint={hint} action={action} className={className}>
    <OutlinedInput id={inputId} fullWidth {...props}
      slotProps={{ input: { ...input, "aria-describedby": hint ? hintId : undefined } }} />
  </FieldShell>
}

type SelectFieldProps = Shell & Omit<NativeSelectProps, "input" | "className" | "id"> & { id?: string }

/** A labelled native select: the platform picker works best on phones and cashier screens. */
export function SelectField({ label, hint, action, className, id, children, ...props }: SelectFieldProps) {
  const fallback = useId()
  const selectId = id ?? fallback
  const hintId = `${selectId}-hint`
  return <FieldShell id={selectId} hintId={hintId} label={label} hint={hint} action={action} className={className}>
    <NativeSelect fullWidth variant="outlined" input={<OutlinedInput />} {...props}
      inputProps={{ ...props.inputProps, id: selectId, "aria-describedby": hint ? hintId : undefined }}>
      {children}
    </NativeSelect>
  </FieldShell>
}

/** Full-height centred layout for pairing, sign-in and loading screens. */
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
