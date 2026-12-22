// PostToolUse hook: lints the changed files and type checks the projects they belong to.
// Edit and Write name their file. For shell commands, Git lists what changed since the last check.
// Exit 2 sends the errors back to Claude. The edit itself is already saved.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'

const started = Date.now()
const input = JSON.parse(readFileSync(0, 'utf8'))
const cwd = input.cwd ?? '.'
const path = input.tool_input?.file_path
const command = input.tool_input?.command

function git(root, ...args) {
  const result = spawnSync('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', timeout: 10_000 })
  return result.status === 0 ? result.stdout : ''
}

// Checks the current checkout and any worktree the command names, never those of other agents.
function changedByShell() {
  const current = git(cwd, 'rev-parse', '--show-toplevel').trim()
  if (!current) return []
  const roots = git(cwd, 'worktree', 'list', '--porcelain').split(/\r?\n/)
    .filter((line) => line.startsWith('worktree ')).map((line) => line.slice(9))
    .filter((root) => root === current || new RegExp(`(?<![\\w-])${basename(root).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(command))

  const folder = join(tmpdir(), 'primos-check-edit')
  const stateFile = join(folder, `${String(input.session_id ?? 'unknown').replace(/[^\w-]/g, '')}.json`)
  let checked = {}
  try { checked = JSON.parse(readFileSync(stateFile, 'utf8')) } catch { /* first check of this session */ }

  const files = new Set()
  for (const root of roots) {
    const since = checked[root] ?? started - 5 * 60_000
    checked[root] = started
    const names = [
      git(root, 'diff', '--name-only', '-z', 'HEAD'),
      git(root, 'ls-files', '--others', '--exclude-standard', '-z', '--full-name'),
      // Files edited and committed by the same command.
      git(root, 'log', '--no-merges', '--name-only', '-z', '--format=', `--since=${new Date(since).toISOString()}`),
    ].join('\0').split('\0').map((name) => name.trim()).filter(Boolean)
    for (const name of names) {
      const file = resolve(root, name)
      if (existsSync(file) && statSync(file).mtimeMs >= since) files.add(file)
    }
  }
  mkdirSync(folder, { recursive: true })
  writeFileSync(stateFile, JSON.stringify(checked))
  return [...files]
}

const files = path ? [resolve(cwd, path)] : command ? changedByShell() : []

// Grouped by app folder, found from the file, so an edit in another worktree is checked there.
const apps = new Map()
for (const file of files) {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) || !existsSync(file)) continue
  let app = dirname(file)
  while (!existsSync(join(app, 'tsconfig.server.json')) && dirname(app) !== app) app = dirname(app)
  if (dirname(app) === app) continue
  const name = relative(app, file).replaceAll('\\', '/')
  if (/^(?:node_modules|dist|generated|data)\//.test(name)) continue
  apps.set(app, [...(apps.get(app) ?? []), name])
}

const tools = { oxlint: 'node_modules/oxlint/bin/oxlint', tsc: 'node_modules/typescript/bin/tsc' }
const problems = []
const unchecked = []
for (const [app, names] of apps) {
  if (!Object.values(tools).every((tool) => existsSync(join(app, tool)))) {
    unchecked.push(app)
    continue
  }
  const run = (label, tool, ...args) => {
    const result = spawnSync(process.execPath, [tools[tool], ...args], { cwd: app, encoding: 'utf8', timeout: 25_000 })
    if (result.status === 0) return
    const lines = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`.trim().split(/\r?\n/)
    const more = lines.length > 20 ? `\n(${lines.length - 20} more lines)` : ''
    problems.push(`${label} in ${app}:\n${lines.slice(0, 20).join('\n')}${more}`)
  }
  run('oxlint', 'oxlint', '--quiet', ...names)
  if (names.some((name) => name.startsWith('src/'))) run('tsc tsconfig.app.json', 'tsc', '-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false')
  if (names.some((name) => name.startsWith('server/') || name === 'src/domain.ts')) run('tsc tsconfig.server.json', 'tsc', '-p', 'tsconfig.server.json', '--noEmit', '--pretty', 'false')
}

if (problems.length) {
  const names = [...apps.values()].flat()
  const shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '')
  console.error(`Checks failed after editing ${shown}. Errors that a planned later edit will fix can wait.\n\n${problems.join('\n\n')}`)
  process.exit(2)
}
// Shown to the user only: a new worktree has no packages yet.
if (unchecked.length) console.log(JSON.stringify({ systemMessage: `Edit not checked: no packages installed in ${unchecked.join(', ')}` }))
