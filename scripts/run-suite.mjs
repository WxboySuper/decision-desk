// Runs a suite from tests/suites.json (tests, build, smoke checks) one step at a time with uniform status lines:
//
//                RUN   observer-station.test.ts   (no counter: the counter only counts finished steps)
//   [ 3/47   6%] PASS  observer-station.test.ts  1.7s
//   [ 4/47   9%] FAIL  house-desk.test.ts  0.9s (exit 1)
//
// Each test's own output is indented beneath its status line. On GitHub Actions it is collapsed into a
// foldable group for passing files and left open (with an error annotation) for failures. A run stops at the
// first failure with the child's exit code.
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { readShardArg, shardEntries } from './shard.mjs'

const args = process.argv.slice(2)
const name = args[0]
let shard
try {
  shard = readShardArg(args.slice(1))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const suites = JSON.parse(readFileSync(new URL('../tests/suites.json', import.meta.url), 'utf8'))
let entries = suites[name]
if (entries && shard) entries = shardEntries(entries, shard)
const commands = entries?.map((e) => (typeof e === "string" ? e : e.cmd))
const names = entries?.map((e) =>
  typeof e === 'string' ? e.split(/\s+/).pop().replace(/^tests\//, '') : e.name,
)
if (!commands) {
  console.error(`Unknown suite "${name}". Known: ${Object.keys(suites).join(', ')}`)
  process.exit(2)
}
const shardLabel = shard ? ` shard ${shard.index}/${shard.total}` : ''

const ci = process.env.GITHUB_ACTIONS === 'true'
const total = commands.length
if (total === 0) {
  console.log(`[0/0 100%] DONE  no steps in ${name}${shardLabel}`)
  process.exit(0)
}
const width = String(total).length
const tag = (done) =>
  `[${String(done).padStart(width)}/${total} ${String(Math.round((done / total) * 100)).padStart(3)}%]`
const fmt = (ms) => (ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`)
const indent = (text) =>
  text.replace(/\r?\n$/, '').split(/\r?\n/).map((l) => `    ${l}`).join('\n')

function run(cmd, live) {
  return new Promise((resolve) => {
    const child = spawn(cmd, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let tail = ''
    const onData = (buf) => {
      const text = buf.toString()
      out += text
      if (!live) return
      // Stream complete lines, indented, so long local runs show progress.
      tail += text
      const lines = tail.split(/\r?\n/)
      tail = lines.pop()
      for (const l of lines) console.log(`    ${l}`)
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('close', (code) => {
      if (live && tail) console.log(`    ${tail}`)
      resolve({ code: code ?? 1, out })
    })
  })
}

const started = Date.now()
for (let i = 0; i < total; i++) {
  const cmd = commands[i]
  const file = names[i]
  console.log(`${' '.repeat(tag(0).length)} RUN   ${file}`)
  const t = Date.now()
  const { code, out } = await run(cmd, !ci)
  const took = fmt(Date.now() - t)
  if (code !== 0) {
    if (ci && out.trim()) console.log(indent(out))
    console.error(`${tag(i)} FAIL  ${file}  ${took} (exit ${code})`)
    if (ci) console.log(`::error title=Test failed::${file} exited with code ${code} (${tag(i)})`)
    process.exit(code)
  }
  const line = `${tag(i + 1)} PASS  ${file}  ${took}`
  if (ci && out.trim()) {
    console.log(`::group::${line}`)
    console.log(indent(out))
    console.log('::endgroup::')
  } else {
    console.log(line)
  }
}
console.log(`[${total}/${total} 100%] DONE  all ${total} steps passed in ${fmt(Date.now() - started)}${shardLabel}`)
