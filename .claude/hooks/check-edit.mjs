// PostToolUse hook: lints the edited file and type checks the project it belongs to.
// Exit 2 sends the errors back to Claude. The edit itself is already saved.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8'))
const path = input.tool_input?.file_path
if (!path || !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) process.exit(0)
const file = resolve(input.cwd ?? '.', path)

// Found from the file, so an edit in another worktree is checked there.
let app = dirname(file)
while (!existsSync(join(app, 'tsconfig.server.json'))) {
  const parent = dirname(app)
  if (parent === app) process.exit(0)
  app = parent
}
const name = relative(app, file).replaceAll('\\', '/')
if (!existsSync(file) || /^(?:node_modules|dist|generated|data)\//.test(name)) process.exit(0)

const tools = { oxlint: 'node_modules/oxlint/bin/oxlint', tsc: 'node_modules/typescript/bin/tsc' }
if (!Object.values(tools).every((tool) => existsSync(join(app, tool)))) {
  // Shown to the user only: a new worktree has no packages yet.
  console.log(JSON.stringify({ systemMessage: `Edit not checked: no packages installed in ${app}` }))
  process.exit(0)
}

const problems = []
function run(label, tool, ...args) {
  const result = spawnSync(process.execPath, [tools[tool], ...args], { cwd: app, encoding: 'utf8', timeout: 25_000 })
  if (result.status === 0) return
  const lines = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`.trim().split(/\r?\n/)
  const more = lines.length > 20 ? `\n(${lines.length - 20} more lines)` : ''
  problems.push(`${label}:\n${lines.slice(0, 20).join('\n')}${more}`)
}

run('oxlint', 'oxlint', '--quiet', name)
const projects = []
if (name.startsWith('src/')) projects.push('tsconfig.app.json')
if (name.startsWith('server/') || name === 'src/domain.ts') projects.push('tsconfig.server.json')
for (const project of projects) run(`tsc ${project}`, 'tsc', '-p', project, '--noEmit', '--pretty', 'false')

if (problems.length) {
  console.error(`Checks failed after editing ${name}. Errors that a planned later edit will fix can wait.\n\n${problems.join('\n\n')}`)
  process.exit(2)
}
