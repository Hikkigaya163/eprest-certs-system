import http from 'node:http'
import { consoleAccount } from './console.js'
import { isIP } from 'node:net'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { Store } from './store.js'
import { readRows, template } from './sheets.js'
import { requireThat, Problem } from './domain.js'

process.umask(0o077)
const port = Number(process.env.PORT || 3510),
  host = process.env.HOST_EP || '127.0.0.1'
const local = 'http://127.0.0.1:' + port
const url = new URL(process.env.URL_PUBLICA || local)
const base = url.origin
const https = url.protocol === 'https:'
requireThat(
  (base === local || https) &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password &&
    base.length <= 130,
  'Use URL_PUBLICA com a origem HTTPS, sem caminho.',
)
requireThat(host === '127.0.0.1' || https, 'O acesso externo exige URL_PUBLICA com HTTPS.')
const portal = new URL(process.env.URL_CONSULTA || 'https://eprest.grupoamgbrasil.com/validar')
requireThat(
  portal.origin !== base &&
    portal.protocol === 'https:' &&
    !portal.username &&
    !portal.password &&
    !portal.hash &&
    !portal.search &&
    portal.href.length <= 96,
  'Configure URL_CONSULTA com a página HTTPS do portal EPREST, fora do painel.',
)
const db = new Store(process.env.DADOS || 'dados', portal.href.replace(/\/+$/, ''))
const proxy = process.env.PROXY_CONFIAVEL === '1'
const random = () => randomBytes(32).toString('hex')
const sessions = new Map(),
  attempts = new Map()
const ttl = 8 * 3600000
const cookieName = https ? '__Host-eprestCert' : 'eprestCert'
const cookie = (token, life) =>
  cookieName +
  '=' +
  token +
  '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
  life +
  (https ? '; Secure' : '')
const active = new Set()
function cleanup() {
  for (const [k, v] of sessions) {
    if (v.end < Date.now()) sessions.delete(k)
    else if (v.review?.end < Date.now()) delete v.review
  }
  for (const [k, v] of attempts) if (v.end < Date.now()) attempts.delete(k)
}
setInterval(cleanup, 60000).unref()
async function input(req, raw = false) {
  const parts = []
  let length = 0
  for await (const c of req) {
    length += c.length
    requireThat(length <= (raw ? 2097152 : 131072), 'Envio muito grande. Confira o tamanho do arquivo.', 413)
    parts.push(c)
  }
  const b = Buffer.concat(parts)
  if (raw) return b
  let data
  try {
    data = JSON.parse(b.toString())
  } catch {}
  requireThat(data && typeof data === 'object' && !Array.isArray(data), 'Dados em formato inválido.')
  return data
}
const files = {
  '/amostra.png': 'amostra.png',
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/eprest.png': 'eprest.png',
  '/icon.svg': 'icon.svg',
  '/icons.svg': 'icons.svg',
}
for (const f of [
  'Montserrat_400Regular.ttf',
  'Montserrat_700Bold.ttf',
  'Jost_400Regular.ttf',
  'Jost_700Bold.ttf',
])
  files['/fonts/' + f] = 'fonts/' + f
const mime = {
  js: 'text/javascript',
  html: 'text/html',
  css: 'text/css',
  png: 'image/png',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
}
const server = http.createServer(async (req, res) => {
  function send(data, code = 200, type = 'application/json; charset=utf-8') {
    res.writeHead(code, { 'Content-Type': type })
    res.end(typeof data === 'string' || data instanceof Uint8Array ? data : JSON.stringify(data))
  }
  function download(bytes, name) {
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"')
    send(bytes, 200, mime[name.split('.').pop()])
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:",
  )
  try {
    const path = (req.url || '').split('?')[0],
      post = req.method === 'POST'
    const hosts = https ? [url.host] : [url.host, 'localhost:' + port]
    requireThat(hosts.includes(req.headers.host), 'Endereço de acesso inválido.', 403)
    requireThat(req.method === 'GET' || post, 'Método inválido.', 405)
    if (post) {
      const allowed = https ? [base] : [base, 'http://localhost:' + port]
      requireThat(
        allowed.includes(req.headers.origin) && req.headers['x-eprest'] === '1',
        'Atualize a página e tente novamente.',
        403,
      )
    }
    if (!post && path === '/api/brand') return send({ logoId: db.activeLogo()?.id ?? null })
    if (!post && path === '/logo.png') {
      const current = db.activeLogo()
      return send(current ? db.logoBytes(current.id) : fs.readFileSync('public/eprest.png'), 200, mime.png)
    }
    if (!post && path === '/health') return send({ ok: true })
    if (!post && Object.hasOwn(files, path)) {
      const file = files[path]
      return send(fs.readFileSync(join('public', file)), 200, mime[file.split('.').pop()])
    }
    if (!path.startsWith('/api/') || path === '/api/setup' || path.startsWith('/api/validar'))
      throw new Problem('Página não encontrada.', 404)
    const token = (req.headers.cookie || '')
      .split(/;\s*/)
      .find((c) => c.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1)
    const session = sessions.get(token),
      user = session && session.end > Date.now() ? db.user(session.id) : null
    if (!post && path === '/api/session') return send({ user: user || null })
    if (post && path === '/api/login') {
      const data = await input(req)
      const forwarded = String(req.headers['x-forwarded-for'] || '')
        .split(',')
        .at(-1)
        .trim()
      const ip = proxy && isIP(forwarded) ? forwarded : req.socket.remoteAddress
      const k =
        ip + ':' + (typeof data.email === 'string' ? data.email.trim().toLowerCase().slice(0, 254) : '')
      for (const name of [ip, k]) {
        const a = attempts.get(name)
        if (!a || a.end < Date.now()) attempts.set(name, { end: Date.now() + 300000, count: 1 })
        else
          requireThat(++a.count <= (name === ip ? 80 : 10), 'Muitas tentativas. Aguarde cinco minutos.', 429)
      }
      const account = db.login(data)
      attempts.delete(k)
      sessions.delete(token)
      const sid = random()
      sessions.set(sid, { id: account.id, end: Date.now() + ttl })
      res.setHeader('Set-Cookie', cookie(sid, ttl / 1000))
      return send({ ok: true })
    }
    requireThat(user, 'Entre novamente para continuar.', 401)
    const savedLogo = path.match(/^\/api\/logos\/([1-9]\d{0,14})\.png$/)
    if (!post && savedLogo) return send(db.logoBytes(Number(savedLogo[1])), 200, mime.png)
    if (post && (path === '/api/logo' || path === '/api/logo/reset')) {
      requireThat(user.role === 'Owner', 'Acesso restrito ao Owner.', 403)
      const bytes = path === '/api/logo' ? await input(req, true) : null
      const next = db.changeLogo(user, bytes)
      return send({ logoId: next?.id ?? null })
    }
    if (post && path === '/api/logout') {
      sessions.delete(token)
      res.setHeader('Set-Cookie', cookie('', 0))
      return send({ ok: true })
    }
    if (post && path === '/api/password') {
      const data = await input(req)
      db.changePassword(user.id, data.currentPassword, data.password)
      for (const [sid, s] of sessions) if (s.id === user.id) sessions.delete(sid)
      res.setHeader('Set-Cookie', cookie('', 0))
      return send({ ok: true })
    }
    if (!post && path === '/api/state') return send(db.state(user))
    if (post && path === '/api/users') {
      requireThat(user.role === 'Owner', 'Acesso restrito ao Owner.', 403)
      const d = await input(req)
      if (d.id) {
        db.toggleAdmin(d.id, d.active)
        for (const [sid, s] of sessions) if (s.id === d.id) sessions.delete(sid)
        return send({ ok: true })
      }
      return send(db.addUser(d))
    }
    if (post && ['/api/courses', '/api/people'].includes(path))
      return send(db.save(path.slice(5), await input(req)))
    if (post && path === '/api/history') return send(db.history(await input(req)))
    if (post && path === '/api/preview') return send(db.preview(await input(req)))
    const model = path.match(/^\/api\/modelo\.(xlsx|csv)$/)
    if (!post && model) return download(await template(model[1]), 'EPREST-lote.' + model[1])
    const batchFile = path.match(/^\/api\/lote\/([a-f0-9-]{36})\.zip$/)
    if (!post && batchFile) return download(db.zip(batchFile[1]), 'EPREST-lote-' + batchFile[1] + '.zip')
    const file = path.match(/^\/api\/cert\/([A-Z0-9-]{19})(\.pdf)?$/)
    if (file) {
      if (post && !file[2]) return send(db.suspend(file[1], await input(req), user))
      if (!post && file[2]) return download(db.download(file[1]), 'EPREST-' + file[1] + '.pdf')
      if (!post) return send(db.detail(file[1]))
    }
    const bulk = path.match(/^\/api\/review\.(csv|xlsx)$/)
    if (post && (bulk || path === '/api/review')) {
      delete session.review
      const rows = bulk ? await readRows(await input(req, true), bulk[1]) : [await input(req)]
      const p = db.prepare(rows, !!bulk)
      const ok = p.entries.length === p.results.length
      if (ok) session.review = { ...p, end: Date.now() + 900000, id: random() }
      return send({
        id: ok ? session.review.id : null,
        results: p.results,
        pages: !bulk && ok ? db.preview(rows[0]) : undefined,
      })
    }
    if (post && path === '/api/issue') {
      const { id } = await input(req),
        review = session.review
      requireThat(
        review && review.id === id && review.end > Date.now(),
        'A prévia expirou ou mudou. Revise os dados novamente.',
        409,
      )
      requireThat(!active.has(user.id), 'Outra emissão está em andamento.', 409)
      active.add(user.id)
      delete session.review
      try {
        return send(await db.issue(review, user))
      } finally {
        active.delete(user.id)
      }
    }
    throw new Problem('Página não encontrada.', 404)
  } catch (e) {
    if (!(e instanceof Problem))
      console.error('Erro interno:', e.name, e.code || '', e.stack?.split('\n')[1] || '')
    send(
      { error: e instanceof Problem ? e.message : 'Não foi possível concluir a operação. Confira os dados.' },
      e.status || 500,
    )
  }
})
server.requestTimeout = 120000
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'Porta em uso. Confira se o painel já está aberto em ' + base
      : 'Falha ao iniciar o painel: ' + e.message,
  )
  process.exitCode = 1
})
async function start() {
  const cli = process.argv.slice(2)
  if (cli.includes('--owner') || cli.includes('--migrar') || (cli.includes('--abrir') && !db.hasUser())) {
    await consoleAccount(db, cli)
    if (!cli.includes('--abrir')) {
      db.db.close()
      return
    }
  }
  server.listen(port, host, () => {
    console.log(
      '\n EPREST Certificados v0.2.1\n ' +
        base +
        '\n Mantenha esta janela aberta. Para encerrar, pressione Ctrl+C.\n',
    )
    if (process.argv.includes('--abrir') && process.platform === 'win32' && base === local) {
      execFile('cmd.exe', ['/d', '/c', 'start', '', local], { windowsHide: true }, (err) => {
        if (err) console.log('Abra no navegador ' + local)
      })
    }
  })
}
start().catch((err) => {
  console.error(err instanceof Problem ? err.message : 'Não foi possível iniciar a aplicação.')
  process.exitCode = 1
})
