/** Whether this process answers customers: never on a demonstration, and not while the data is being replaced. */
let running: AbortController | undefined
export const whatsappRunning = () => !!running
export function beginRun() {
  if (running) return null
  return (running = new AbortController()).signal
}
export function endRun() {
  running?.abort()
  running = undefined
}
