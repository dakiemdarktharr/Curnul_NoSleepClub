import { preview } from 'vite'

// Programmatic preview avoids the CLI's per-worktree lock. Bind only to
// loopback on the fixed ports used by the isolated Playwright suites.
const port = Number(process.argv[2])
if (![4173, 4174, 4175].includes(port)) throw new Error('Invalid test port')
await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
