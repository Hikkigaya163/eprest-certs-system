import fs from 'node:fs'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb } from 'pdf-lib'
import QRCode from 'qrcode'
import { requireThat, br, formatCPF, duration, validity, Problem } from './domain.js'

const logo = fs.readFileSync('public/eprest.png')
const fonts = ['400Regular', '700Bold'].map((x) => fs.readFileSync('public/fonts/Montserrat_' + x + '.ttf'))
const faces = fonts.map((x) => fontkit.create(x))
const navy = '#092746',
  blue = '#194FA6',
  gold = '#FFBE2B',
  soft = '#EEF4FD',
  slate = '#435C78',
  rule = '#C7D6E8',
  white = '#FFFFFF'
const W = 841.89,
  H = 595.28,
  mid = W / 2
const widths = [new Map(), new Map()]
function width(value, size, b = 0) {
  const f = faces[b]
  let w = 0
  for (const c of value) {
    if (!widths[b].has(c)) {
      const point = c.codePointAt(0)
      requireThat(
        f.hasGlyphForCodePoint(point),
        'O caractere “' + c + '” não está disponível na fonte do certificado.',
      )
      widths[b].set(c, f.glyphForCodePoint(point).advanceWidth / f.unitsPerEm)
    }
    w += widths[b].get(c)
  }
  return w * size
}
function wrap(value, size, b, max) {
  const result = []
  for (const word of value.split(' ')) {
    if (width(word, size, b) > max) return null
    const last = result.at(-1)
    if (last && width(last + ' ' + word, size, b) <= max) result[result.length - 1] += ' ' + word
    else result.push(word)
  }
  return result
}
function roman(n) {
  let r = ''
  for (const [v, s] of [
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]) {
    while (n >= v) {
      r += s
      n -= v
    }
  }
  return r
}
export function layout(record, base, demo = false) {
  const { course: m, conclusion, issued, expires, cpf, name } = record
  const id = demo ? 'DEMO-0000-0000-0000' : record.code,
    url = base + '/' + id
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
  const pages = [[], []]
  let page = pages[0]
  const rect = (x, y, w, h, c) => page.push(['r', x, y, w, h, c])
  const path = (d, c) => page.push(['p', d, c])
  function line(value, cx, y, size, b = 0, c = navy, align = 'center') {
    const w = width(value, size, b),
      x = cx - (align === 'center' ? w / 2 : align === 'right' ? w : 0)
    page.push(['t', x, y, value, size, b, c, w])
  }
  function fit(value, cx, y, size, b, color, max, min = 7, align = 'center') {
    const chosen = Math.min(size, max / Math.max(0.001, width(value, 1, b)))
    requireThat(
      chosen >= min,
      'Texto longo demais para o certificado. Abrevie “' + value.slice(0, 26) + '…”.',
    )
    line(value, cx, y, chosen, b, color, align)
  }
  function block(value, cx, cy, size, min, b, color, max, limit, label) {
    for (let f = size; f >= min; f -= 0.5) {
      const rows = wrap(value, f, b, max)
      if (rows?.length > 1 && f > 20) continue
      if (rows && rows.length <= limit) {
        rows.forEach((s, i) => line(s, cx, cy + (i - (rows.length - 1) / 2) * f * 1.13, f, b, color))
        return
      }
    }
    throw new Problem('Abrevie ' + label + ' para caber no modelo A4.')
  }
  function frame(n) {
    rect(0, 0, W, H, white)
    rect(0, 0, W, 9, navy)
    rect(0, H - 9, W, 9, navy)
    rect(0, 9, 9, H - 18, navy)
    rect(W - 9, 9, 9, H - 18, navy)
    for (const flip of [false, true]) {
      for (const [a, b, c] of [
        [0, 76, navy],
        [76, 106, blue],
        [106, 116, gold],
        [120, 126, '#81A9DB'],
      ]) {
        path(
          'M' +
            [
              [a, 8],
              [b, 8],
              [8, b],
              [8, a],
            ]
              .map(([x, y]) => (flip ? W - x + ' ' + (H - y) : x + ' ' + y))
              .join(' L') +
            ' Z',
          c,
        )
      }
    }
    rect(141, 24, W - 282, 0.7, rule)
    rect(140, H - 24, W - 280, 0.7, rule)
    page.push(['logo', mid - 61, 35, 122, 35.5])
    const center = 737,
      top = 44,
      side = 62,
      d = side / qr.size
    rect(center - 57, 20, 114, 114, white)
    line('AUT ID', center, 35, 8.3, 1, blue)
    let qrpath = ''
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (!qr.get(y, x)) continue
        const start = x
        while (x + 1 < qr.size && qr.get(y, x + 1)) x++
        qrpath +=
          'M' +
          (center - side / 2 + start * d).toFixed(3) +
          ' ' +
          (top + y * d).toFixed(3) +
          'h' +
          ((x - start + 1) * d + 0.02).toFixed(3) +
          'v' +
          (d + 0.02).toFixed(3) +
          'h-' +
          ((x - start + 1) * d + 0.02).toFixed(3) +
          'Z'
      }
    }
    path(qrpath, navy)
    fit(id, center, 122, 8, 1, navy, 103)
    line(n === 1 ? '01   /   02' : '02   /   02', 48, H - 37, 8.4, 1, blue, 'left')
    if (demo) line('AMOSTRA   •   SEM VALIDADE', mid, H - 36, 9, 1, '#AD4506')
    else fit('AUT ID   •   ' + base, mid, H - 36, 8.5, 0, slate, 490)
  }
  const label = [m.standard, m.item && 'Item ' + m.item].filter(Boolean).join('   •   ') || m.code
  frame(1)
  line('CERTIFICADO DE CONCLUSÃO', mid, 119, 26, 1, navy)
  rect(mid - 24, 133, 48, 3, gold)
  line('Certificamos que', mid, 162, 12, 0, slate)
  block(name, mid, 201, 28, 12, 1, blue, 687, 2, 'o nome do aluno')
  line('CPF  ' + formatCPF(cpf), mid, 237, 11, 0, slate)
  line('concluiu com aprovação o treinamento de', mid, 267, 12, 0, navy)
  block(m.name, mid, 300, 20, 10, 1, navy, 685, 2, 'o nome do curso')
  fit(label, mid, 331, 11, 1, blue, 680)
  rect(64, 353, W - 128, 63, soft)
  const info = [
    ['DURAÇÃO', duration(m.minutes)],
    ['VALIDADE', validity(m.months)],
    ['CONCLUSÃO', br(conclusion)],
    ['EMISSÃO', br(issued)],
    ['VENCIMENTO', br(expires)],
  ]
  const step = (W - 128) / 5
  info.forEach(([title, value], i) => {
    const cx = 64 + (i + 0.5) * step
    if (i) rect(64 + step * i, 366, 0.8, 36, rule)
    line(title, cx, 377, 8, 1, blue)
    fit(value, cx, 396, 12, 1, navy, step - 10)
  })
  const cols = m.team.length + 1,
    col = (W - 120) / cols
  for (let i = 0; i < cols; i++) {
    const p = m.team[i],
      cx = 60 + col * (i + 0.5),
      max = col - 22
    rect(cx - max / 2, 477, max, 0.7, slate)
    if (!p) {
      line('Aluno(a)', cx, 492, 10, 1)
      continue
    }
    let ok = false
    for (let sz = 9.5; sz >= 7; sz -= 0.25) {
      const desc = [
        [p.name, sz + 0.6, 1, navy],
        [p.role, sz - 0.2, 1, blue],
        [p.qualification, sz, 0, slate],
        [p.credentials.join('  •  '), sz, 0, navy],
      ]
      const lines = desc.map(([v, s, b, c]) => wrap(v, s, b, max)?.map((t) => [t, s, b, c]))
      if (lines.some((x) => !x)) continue
      let y = 481
      if (lines.flat().reduce((sum, [, s]) => sum + s + 1.85, 0) > 65) continue
      for (const [t, s, b, c] of lines.flat()) line(t, cx, (y += s + 1.85), s, b, c)
      ok = true
      break
    }
    requireThat(ok, 'Assinatura de ' + p.name + ' excede o espaço. Abrevie a qualificação ou as credenciais.')
  }
  page = pages[1]
  frame(2)
  line('CONTEÚDO PROGRAMÁTICO', mid, 115, 23, 1, navy)
  block(m.name, mid, 149, 16, 10, 1, blue, 585, 2, 'o nome do curso')
  fit(label + '   •   ' + duration(m.minutes), mid, 178, 10.5, 1, slate, 680)
  const top = 199,
    available = 255
  let ready = false
  for (let size = 11.1; size >= 8; size -= 0.25) {
    const rows = m.topics.map((s) => wrap(s, size, 0, 624))
    if (rows.some((r) => !r)) continue
    const lineH = size * 1.32,
      padding = (available - rows.flat().length * lineH) / rows.length
    if (padding < 4) continue
    let y = top
    const space = Math.min(padding, 24)
    for (const [i, lines] of rows.entries()) {
      const h = space + lines.length * lineH
      rect(63, y, W - 126, h, i % 2 ? white : soft)
      rect(63, y, 3, h, i % 2 ? '#ACC4EC' : blue)
      line(roman(i + 1), 91, y + h * 0.5 + size * 0.34, size, 1, blue)
      lines.forEach((s, j) => line(s, 122, y + space * 0.5 + size + j * lineH, size, 0, navy, 'left'))
      y += h
    }
    ready = true
    break
  }
  requireThat(ready, 'O programa não cabe em uma página. Reduza a quantidade ou a extensão dos tópicos.')
  rect(64, 469, W - 128, 0.8, rule)
  line('LOCAL DO TREINAMENTO', mid, 488, 8.5, 1, blue)
  block(m.location, mid, 506, 10.5, 8, 0, navy, 625, 2, 'o local')
  fit(m.issuer, mid, 529, 10, 1, navy, 618, 6.8)
  if (m.contact) fit(m.contact, mid, 544, 9, 0, slate, 566, 6.8)
  return pages
}
const color = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255))
export async function pdf(pages, code) {
  const doc = await PDFDocument.create()
  doc.setTitle('EPREST | Certificado de conclusão | ' + code)
  doc.setAuthor('EPREST • Escola da Prevenção')
  doc.registerFontkit(fontkit)
  const font = await Promise.all(
    fonts.map((bytes) => doc.embedFont(bytes, { subset: true, features: { liga: false, kern: false } })),
  )
  const brand = await doc.embedPng(logo)
  for (const ops of pages) {
    const page = doc.addPage([W, H])
    for (const [type, x, y, a, b, c, d] of ops) {
      if (type === 't') page.drawText(a, { x, y: H - y, font: font[c], size: b, color: color(d) })
      if (type === 'r') page.drawRectangle({ x, y: H - y - b, width: a, height: b, color: color(c) })
      if (type === 'logo') page.drawImage(brand, { x, y: H - y - b, width: a, height: b })
      if (type === 'p') page.drawSvgPath(x, { x: 0, y: H, color: color(y) })
    }
  }
  return Buffer.from(await doc.save())
}
