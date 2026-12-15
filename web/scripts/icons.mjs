import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
const logo = readFileSync('public/mark.svg', 'utf8')
for (const n of [180, 192, 512, 'maskable']) {
  const source = n === 'maskable' ? logo.replace('rx="26"', 'rx="0"') : logo
  const rendered = new Resvg(source, { fitTo: { mode: 'width', value: n === 'maskable' ? 512 : n } }).render()
  writeFileSync('public/' + (n === 'maskable' ? n : 'icon-' + n) + '.png', rendered.asPng())
}
