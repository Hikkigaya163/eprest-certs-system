import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { Store } from '../src/store.js'

const secret = () => randomBytes(24).toString('hex')
const owner = { name: 'Responsável', email: 'owner@example.test', password: secret() }
const admin = { name: 'Emissão', email: 'emissao@example.test', password: secret() }
function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'acesso-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}
test('Identidade interna é um e-mail válido e único. A conta da Alpha preserva o ID.', (t) => {
  const db = new Store(temp(t), 'https://portal.example.test/validar')
  t.after(() => db.db.close())
  assert.throws(() => db.addUser({ ...owner, email: 'nome' }, true), /e-mail/i)
  const first = db.addUser({ ...owner, email: ' OwNER@Example.TEST ' }, true)
  assert.equal(first.email, owner.email)
  assert.equal(db.login(owner).id, first.id)
  assert.throws(() => db.addUser({ ...admin, email: 'OWNER@EXAMPLE.TEST' }), /e-mail/i)
  assert.throws(() => db.login({ ...owner, password: 'inválida' }), /E-mail ou senha/)
  db.run("UPDATE users SET username='apelido' WHERE id=?", first.id)
  db.migrateIdentity('apelido', owner.email)
  assert.equal(db.login(owner).id, first.id)
  assert.equal(db.user(first.id).role, 'Owner')
})
test('O painel não expõe consulta, cadastro público, API de verificação nem login por apelido', async (t) => {
  const dir = temp(t)
  const db = new Store(dir, 'https://portal.example.test/validar')
  db.addUser(owner, true)
  db.db.close()
  const port = String(15250 + Math.floor(Math.random() * 14000))
  const root = 'http://127.0.0.1:' + port
  const app = spawn(process.execPath, [process.env.TEST_ENTRY || 'src/server.js'], {
    env: {
      ...process.env,
      PORT: port,
      DADOS: dir,
      HOST_EP: '127.0.0.1',
      URL_PUBLICA: root,
      URL_CONSULTA: 'https://portal.example.test/conferir',
    },
  })
  t.after(() => app.kill())
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw Error('Servidor encerrou antes do teste')
    }),
  ])
  const call = async (path, data, cookie = '', origin = root) =>
    fetch(root + path, {
      method: data ? 'POST' : 'GET',
      headers: { cookie, origin, 'X-EPREST': '1', 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    })
  for (const url of ['/validar', '/validar/EXEMPLO', '/api/validar/EXEMPLO', '/api/setup'])
    assert.equal((await call(url, url === '/api/setup' ? owner : null)).status, 404, url)
  assert.equal((await call('/api/state')).status, 401)
  assert.deepEqual(await (await call('/api/brand')).json(), { logoId: null })
  assert.equal((await call('/logo.png')).headers.get('content-type'), 'image/png')
  assert.equal((await call('/api/logos/1.png')).status, 401)
  assert.equal((await call('/api/logo', {})).status, 401)
  assert.deepEqual(await (await call('/api/session')).json(), { user: null })
  assert.equal((await call('/api/login', owner, '', 'https://outro.example.test')).status, 403)
  assert.equal((await call('/api/login', { username: 'owner', password: owner.password })).status, 401)
  const enter = async (person) => {
    const res = await call('/api/login', person)
    assert.equal(res.status, 200)
    const raw = res.headers.get('set-cookie')
    assert.match(raw, /HttpOnly/)
    assert.match(raw, /SameSite=Strict/)
    return raw.split(';')[0]
  }
  const s = await enter(owner)
  const created = await (await call('/api/users', { ...admin, role: 'Owner' }, s)).json()
  assert.equal(created.role, 'Admin')
  const state = await (await call('/api/state', null, s)).json()
  assert.equal(state.base, 'https://portal.example.test/conferir')
  assert.equal(state.users.length, 2)
  assert.ok(!JSON.stringify(state).includes('pass'))
  const a = await enter(admin)
  for (const path of ['/api/logo', '/api/logo/reset']) {
    assert.equal((await call(path, {}, a)).status, 403)
  }
  assert.equal((await call('/api/users', { ...owner }, a)).status, 403)
  const changed = secret()
  assert.equal((await call('/api/password', { currentPassword: 'errada', password: changed }, a)).status, 400)
  assert.equal(
    (await call('/api/password', { currentPassword: admin.password, password: changed }, a)).status,
    200,
  )
  assert.equal((await call('/api/state', null, a)).status, 401)
  assert.equal((await call('/api/login', admin)).status, 401)
  const b = await enter({ ...admin, password: changed })
  assert.equal((await call('/api/users', { id: created.id, active: false }, s)).status, 200)
  assert.equal((await call('/api/state', null, b)).status, 401)
  assert.equal((await call('/api/login', { ...admin, password: changed })).status, 401)
  assert.equal((await call('/api/users', { id: state.user.id, active: false }, s)).status, 400)
  await call('/api/logout', {}, s)
  assert.equal((await call('/api/state', null, s)).status, 401)
})
test('Interface interna oferece e-mail e senha e não inclui links de consulta externa', () => {
  const ui = readFileSync('public/app.js', 'utf8')
  assert.ok(ui.includes('type="email"'))
  assert.ok(!ui.includes('/validar') && !ui.includes('validatePage') && !ui.includes('api/setup'))
})
