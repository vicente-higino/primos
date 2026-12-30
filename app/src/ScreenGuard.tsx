import { Component, useEffect, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { getServerHealth } from "./api"
import { Notice } from "./Shell"

/** Opens the page again once the server answers. Doing it sooner would leave the browser's own error page on a Totem. */
function ComeBack() {
  useEffect(() => {
    const timer = setInterval(() => void getServerHealth().then(() => location.reload()).catch(() => {}), 10_000)
    return () => clearInterval(timer)
  }, [])
  return null
}

/**
 * Keeps a screen that failed to open from taking everything else with it. The usual cause is an update: the file of that
 * screen has another name in the new version, so only opening the page again finds it. `alone`: nobody is there to tap.
 */
export default class ScreenGuard extends Component<{ children: ReactNode; alone?: boolean }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="p-4">
      <Notice severity="error" action={<Button onClick={() => location.reload()}>Atualizar tela</Button>}>Não foi possível abrir esta tela.</Notice>
      {this.props.alone && <ComeBack />}
    </div>
  }
}
