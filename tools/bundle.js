import { build } from 'esbuild'
import fs from 'node:fs'
const names =
  'award badge-check book-open users user-round settings log-out plus arrow-up-from-line search chevron-left chevron-right chevron-down download file-check-2 file-text file-spreadsheet clock-3 circle-alert circle-check circle-slash-2 x menu eye eye-off pencil trash-2 shield-check qr-code upload arrow-right arrow-left user-round-plus save check calendar-days files maximize-2 lock-keyhole link-2 archive folder-open file-down ban rotate-ccw history clipboard-list external-link info building-2 copy laptop circle-plus file-badge list-filter loader-circle graduation-cap sun moon'.split(
    ' ',
  )
const symbols = names.map((name) => {
  const raw = fs.readFileSync('node_modules/lucide-static/icons/' + name + '.svg', 'utf8')
  return (
    '<symbol id="' +
    name +
    '" viewBox="0 0 24 24">' +
    raw.slice(raw.indexOf('>', raw.indexOf('<svg')) + 1, raw.lastIndexOf('</svg>')) +
    '</symbol>'
  )
})
fs.writeFileSync('public/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('') + '</svg>')
await build({
  entryPoints: ['src/server.js'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  outfile: 'eprest.cjs',
  legalComments: 'eof',
  minify: true,
})
