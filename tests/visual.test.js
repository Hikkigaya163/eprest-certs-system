import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, pdf } from '../src/layout.js'
import { sample, exampleCourse, exampleTeam } from '../src/domain.js'
import { PDFDocument } from 'pdf-lib'
import { readFileSync } from 'node:fs'
const base = 'https://eprest.grupoamgbrasil.com/validar'
const sampleRecord = { ...sample({ ...exampleCourse, team: exampleTeam }), code: 'DEMO-0000-0000-0000' }
const texts = (ops) => ops.filter((op) => op[0] === 't')
test('O modelo clássico recupera a moldura e o alinhamento nas duas faces com tipografia geométrica', async () => {
  const old = layout({ ...sampleRecord, artwork: 'editorial' }, base)
  const pages = layout(sampleRecord, base)
  for (let i = 0; i < 2; i++) {
    const logo = pages[i].find(([kind]) => kind === 'logo')
    assert.deepEqual(logo, ['logo', 841.89 / 2 - 61, 35, 122, 35.5])
    assert.deepEqual(pages[i][1], ['r', 0, 0, 841.89, 9, '#092746'])
    assert.equal(pages[i].filter(([kind]) => kind === 'p').length, 9)
    assert.ok(texts(pages[i]).every((op) => op[5] < 2))
    const title = texts(pages[i]).find((op) =>
      op[3] === (i === 0 ? 'CERTIFICADO DE CONCLUSÃO' : 'CONTEÚDO PROGRAMÁTICO'),
    )
    assert.ok(Math.abs(title[1] + title[7] / 2 - 841.89 / 2) < 0.01)
    assert.ok(texts(old[i]).some((op) => op[5] === 3))
    const data = (p) =>
      texts(p[i])
        .map((op) => op[3])
        .join(' ')
    assert.deepEqual(data(pages), data(old))
    assert.ok(data(pages).includes(sampleRecord.code))
    for (const [, x, y, , , , , w] of texts(pages[i])) {
      assert.ok(x >= 0 && x + w <= 842 && y > 0 && y < 595)
    }
  }
  const doc = await PDFDocument.load(await pdf(pages, sampleRecord.code))
  assert.equal(doc.getPageCount(), 2)
  for (const p of doc.getPages()) assert.deepEqual(p.getSize(), { width: 841.89, height: 595.28 })
})
test('O seletor de tema é local e a folha A4 mantém tipografia própria', () => {
  const app = readFileSync('public/app.js', 'utf8')
  assert.match(app, /eprest-tema/)
  assert.match(app, /Jost/)
  assert.match(readFileSync('public/style.css', 'utf8'), /prefers-reduced-motion/)
})

test('A seleção da arte preserva documentos gravados antes do redesign', async (t) => {
  const { Store } = await import('../src/store.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const path = mkdtempSync(join(tmpdir(), 'eprest-art-'))
  const db = new Store(path, base)
  t.after(() => {
    db.db.close()
    rmSync(path, { recursive: true, force: true })
  })
  const owner = db.addUser({ email: 'arte@example.test', name: 'Equipe', password: 'somente em teste' }, true)
  db.save('people', {
    name: 'Marina Duarte',
    qualification: 'Engenheira',
    credentials: [{ label: 'Registro de teste' }],
  })
  const { roles } = await import('../src/domain.js')
  db.save('courses', {
    ...db.courses()[0],
    team: [{ id: db.people()[0].id, role: roles[0], all: true, credentials: [] }],
  })
  const row = { ...sampleRecord, course: db.courses()[0].id, cpf: '52998224725' }
  const prepared = db.prepare([row], false)
  const { record } = prepared.entries[0]
  await db.issue(prepared, owner)
  assert.deepEqual(db.detail(record.code).pages, layout(record, base))
  // Reproduce a stored v0.1 fixture, with its original PDF and no artwork field.
  const { artwork, ...v01 } = record
  assert.equal(artwork, 'classic')
  for (const previous of ['editorial', 'modern']) {
    const archived = { ...v01, artwork: previous }
    const pages = layout(archived, base)
    assert.ok(pages.every((ops) => ops.find(([kind]) => kind === 'logo')[1] === 48))
    const bytes = await pdf(pages, record.code)
    db.run('UPDATE certs SET snapshot=?,pdf=? WHERE code=?', JSON.stringify(archived), bytes, record.code)
    assert.deepEqual(db.detail(record.code).pages, pages)
    assert.deepEqual(Buffer.from(db.download(record.code)), bytes)
  }
  const legacyPages = layout(v01, base)
  const original = await pdf(legacyPages, record.code)
  db.run('UPDATE certs SET snapshot=?,pdf=? WHERE code=?', JSON.stringify(v01), original, record.code)
  assert.deepEqual(db.detail(record.code).pages, legacyPages)
  assert.deepEqual(Buffer.from(db.download(record.code)), original)
})
