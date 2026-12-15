import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pushServer } from './api.mjs'
import { openQueue } from './queue.mjs'

const subject = process.env.VAPID_SUBJECT
if (!subject || !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)) {
  throw new Error('Set VAPID_SUBJECT to the public contact address, including mailto:')
}

process.umask(0o077)
const directory = process.env.DATA_DIR || './data'
mkdirSync(directory, { recursive: true })
const queue = openQueue(join(directory, 'push.sqlite'), subject)
const server = pushServer(queue)
server.listen(Number(process.env.PORT || 3000), () => console.log('Push service ready'))

let stopping = false
let timer
let active
async function poll() {
  let more = false
  try {
    more = await queue.dispatch()
  } catch {
    console.error('Push queue unavailable')
  }
  if (!stopping)
    timer = setTimeout(
      () => {
        active = poll()
      },
      more ? 0 : 3000
    )
}
active = poll()

function shutdown() {
  if (stopping) return
  stopping = true
  clearTimeout(timer)
  server.close(async () => {
    await active
    queue.close()
  })
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
