import { once } from 'node:events'
import { preview } from 'vite'
import { openQueue } from '../server/queue.mjs'
import { pushServer } from '../server/api.mjs'

// Real API and storage, isolated queue with no delivery outside the process.
const queue = openQueue(':memory:', 'mailto:test@example.org', async () => {})
const api = pushServer(queue)
api.listen(0, '127.0.0.1')
await once(api, 'listening')
await preview({
  preview: {
    port: 4173,
    host: '127.0.0.1',
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:' + api.address().port },
  },
})
