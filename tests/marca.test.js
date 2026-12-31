import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync, copyFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/store.js'
import { layout } from '../src/layout.js'
import { exampleTeam, exampleCourse, sample, roles } from '../src/domain.js'
import { PDFDocument } from 'pdf-lib'
const base = 'https://portal.example.test/validar'
function fixture(t) {
  const path = mkdtempSync(join(tmpdir(), 'marca-eprest-'))
  const db = new Store(path, base)
  t.after(() => {
    if (db.db.isOpen) db.db.close()
    rmSync(path, { recursive: true, force: true })
  })
  const owner = db.addUser(
    { email: 'owner@example.test', name: 'Equipe', password: 'teste automático' },
    true,
  )
  const admin = db.addUser({ email: 'admin@example.test', name: 'Admin', password: 'teste automático' })
  db.save('people', {
    name: 'Helena Moura',
    qualification: 'Engenheira',
    credentials: [{ label: 'Conselho A' }],
  })
  db.save('courses', {
    ...db.courses()[0],
    team: [{ id: db.people()[0].id, role: roles[0], all: true, credentials: [] }],
  })
  const row = {
    name: 'João Silva',
    cpf: '52998224725',
    issued: '2026-04-13',
    conclusion: '2026-04-10',
    course: db.courses()[0].id,
  }
  return { db, path, owner, admin, row }
}
function pixels(w, h) {
  const arr = Buffer.alloc(8 + 4 * w * h, 0xff)
  arr.writeUInt32BE(w, 0)
  arr.writeUInt32BE(h, 4)
  for (let p = 8; p < arr.length; p += 4) {
    arr[p] = 15
    arr[p + 1] = 80
  }
  return arr
}
test('O backup conserva a imagem ativa e a marca anterior', (t) => {
  const { db, owner, path } = fixture(t)
  const first = db.changeLogo(owner, pixels(140, 80))
  const second = db.changeLogo(owner, pixels(55, 21))
  const backups = join(path, 'backup')
  execFileSync(process.execPath, ['tools/backup.js'], {
    env: { ...process.env, DADOS: path, BACKUPS: backups },
  })
  const [copy] = readdirSync(backups)
  copyFileSync(join(backups, copy), join(backups, 'eprest.sqlite'))
  const restored = new Store(backups, base)
  try {
    assert.deepEqual(restored.activeLogo(), second)
    for (const { id } of [first, second]) assert.deepEqual(restored.logoBytes(id), db.logoBytes(id))
  } finally {
    restored.db.close()
  }
})
test('O histórico conserva as duas variantes modernistas da v0.2', () => {
  const r = sample({ ...exampleCourse, team: exampleTeam })
  const previous = layout({ ...r, artwork: 'modern' }, base, true)
  const current = layout({ ...r, artwork: 'editorial' }, base, true)
  for (let i = 0; i < 2; i++) {
    assert.ok(previous[i].filter((op) => op[0] === 'p').length > 1)
    assert.equal(current[i].filter((op) => op[0] === 'p').length, 1)
    assert.deepEqual(
      current[i].filter((op) => op[0] === 't').map((op) => op[3]),
      previous[i].filter((op) => op[0] === 't').map((op) => op[3]),
    )
  }
})
test('Apenas o Owner troca e restaura a marca. Dados inválidos não substituem o logo', (t) => {
  const { db, owner, admin } = fixture(t)
  assert.equal(db.activeLogo(), null)
  assert.throws(() => db.changeLogo(admin, pixels(80, 30)), /Owner/)
  assert.throws(() => db.changeLogo(owner, Buffer.from('oi')), /imagem/)
  assert.throws(() => db.changeLogo(owner, pixels(1025, 1)), /imagem/)
  assert.throws(() => db.changeLogo(owner, Buffer.alloc(200)), /imagem/)
  const entry = db.changeLogo(owner, pixels(80, 30))
  assert.equal(entry.id, db.state(admin).logoId)
  assert.throws(() => db.changeLogo(admin, null), /Owner/)
  assert.throws(() => db.changeLogo(owner, pixels(50, 30).subarray(0, 90)), /imagem/)
  assert.equal(db.activeLogo().id, entry.id)
  assert.equal(db.changeLogo(owner, null), null)
  assert.equal(db.activeLogo(), null)
})
test('O lote usa o logo revisado e o histórico preserva marca e PDF após restauração e reinício', async (t) => {
  const { db, owner, row, path } = fixture(t)
  const previous = db.prepare([row], false)
  const first = db.changeLogo(owner, pixels(80, 50))
  await assert.rejects(db.issue(previous, owner), /logotipo/)
  const review = db.prepare(
    [
      { ...row, course: 'NR-35' },
      { ...row, course: 'NR-35', conclusion: '2026-04-11' },
    ],
    true,
  )
  const { codes } = await db.issue(review, owner)
  assert.equal(codes.length, 2)
  const original = db.download(codes[0])
  const pages = db.detail(codes[0]).pages
  for (const list of [db.preview(row), pages, db.detail(codes[1]).pages]) {
    for (const page of list) {
      const [, x, y, w, h, id] = page.find((op) => op[0] === 'logo')
      assert.equal(id, first.id)
      assert.ok(Math.abs(w / h - 1.6) < 0.0001)
      assert.ok(Math.abs(x + w / 2 - 841.89 / 2) < 0.01 && y >= 28 && y + h < 84)
    }
  }
  assert.equal((await PDFDocument.load(original)).getPageCount(), 2)
  db.changeLogo(owner, pixels(100, 20))
  assert.notDeepEqual(
    db.preview(row)[0].find((op) => op[0] === 'logo'),
    pages[0].find((op) => op[0] === 'logo'),
  )
  db.changeLogo(owner, null)
  db.db.close()
  const back = new Store(path, base)
  try {
    assert.equal(back.activeLogo(), null)
    assert.deepEqual(back.download(codes[0]), original)
    assert.deepEqual(back.detail(codes[0]).pages, pages)
    assert.equal(back.logoBytes(first.id).readUInt32BE(16), 80)
  } finally {
    back.db.close()
  }
})
