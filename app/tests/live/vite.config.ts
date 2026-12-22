// The project's Vite config, built into its own folder so a live test run leaves `dist` and `npm run dev` alone.
// `vite preview` reuses the project's /api proxy, which follows API_PORT.
import { mergeConfig } from "vite"
import base from "../../vite.config.ts"
import { liveFolder } from "./ports.ts"

export default mergeConfig(base, { cacheDir: liveFolder + "/vite", build: { outDir: liveFolder + "/dist", emptyOutDir: true } })
