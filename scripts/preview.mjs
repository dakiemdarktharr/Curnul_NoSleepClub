import { randomBytes } from 'node:crypto'
import { preview } from 'vite'

// Programmatic preview avoids the CLI's per-worktree lock. Bind only to
// loopback on the fixed ports used by the isolated Playwright suites.
const port = Number(process.argv[2])
if (![4173, 4174, 4175, 4176].includes(port))
  throw new Error('Invalid test port')
// This ephemeral key is only for synthetic MFA sessions on the isolated test server.
if (port === 4176)
  process.env.CURNUL_TOTP_V1_KEY = randomBytes(32).toString('hex')
await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
