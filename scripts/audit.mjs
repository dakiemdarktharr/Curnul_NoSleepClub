import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'

// Run at the repository root. Read only names for potentially sensitive files.
const tracked = new Set(
  execFileSync('git', ['ls-files', '--cached', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean),
)
const required = [
  'README.md',
  'AGENTS.md',
  'docs/AGENT_WORKFLOW.md',
  'docs/ARCHITECTURE.md',
  'docs/COMPETITION.md',
  'docs/HANDOFF.md',
  'docs/PROPOSAL.md',
  'docs/QA.md',
  'docs/RISKS.md',
  'docs/ROADMAP.md',
]

const issues = []
for (const path of required) {
  if (
    !tracked.has(path) ||
    !lstatSync(path, { throwIfNoEntry: false })?.isFile() ||
    !readFileSync(path, 'utf8').trim()
  ) {
    issues.push('Missing, empty or untracked document: ' + path)
  }
}

let envCount = 0
let dataCount = 0
for (const path of tracked) {
  if (/\.(pem|p8|pfx|key|pkcs8|curnul-backup)$/i.test(path)) issues.push("Private key file extension is not allowed")
  const parts = path.toLowerCase().split('/')
  if (parts.some((part) => part.startsWith('.env') && part !== '.env.example')) {
    envCount++
  }
  const tokens = path.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z0-9]+/)
  const dataPath = tokens.some((token) => /^(fixtures?|data|datasets?|exports?|dumps?|records?)$/.test(token))
  const dataFile = /\.(csv|tsv|xlsx?|jsonl?|ndjson|parquet|sql|sqlite3?|db|zip|xml|pdf|ya?ml|txt)$/.test(parts.at(-1))
  const sensitive = tokens.some((token) => /^(customers?|clients?|production|prod|real|pii)$/.test(token))
  if (sensitive && (dataPath || dataFile)) dataCount++
}
if (envCount) issues.push('Tracked environment paths: ' + envCount)
if (dataCount) issues.push('Possible customer data paths: ' + dataCount)
if (issues.length) {
  for (const issue of issues) console.error(issue)
  process.exitCode = 1
} else {
  console.log('Path audit passed. Required documents: ' + required.length + '. Tracked paths: ' + tracked.size)
}
