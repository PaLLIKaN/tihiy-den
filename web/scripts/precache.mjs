import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const components = ['react', 'react-dom', 'scheduler', 'dexie', 'dexie-react-hooks', 'lucide-react',
  '@fontsource/lora', '@fontsource-variable/manrope']
const notices = components.map(name => name + '\n\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'))
writeFileSync('dist/licenses.txt', notices.join('\n\n'))

const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => (f.parentPath + '/' + f.name).replaceAll('\\', '/').slice(4))
  .filter((f) => f != '/sw.js')
  .sort()
const source = readFileSync('worker.js', 'utf8')
const hash = createHash('sha256').update(source)
for (const f of files) hash.update(f).update(readFileSync('dist' + f))
writeFileSync(
  'dist/sw.js',
  'const CACHE="tihiy-' +
    hash.digest('hex').slice(0, 16) +
    '", FILES=' +
    JSON.stringify(files) +
    ';\n' +
    source
)
