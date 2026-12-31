import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PDFDocument } from 'pdf-lib'
import ExcelJS from 'exceljs'
import { unzipSync } from 'fflate'
import { Store } from '../src/store.js'
import { readRows, template } from '../src/sheets.js'
import { layout } from '../src/layout.js'
import {
  student,
  date,
  cpf,
  expires,
  status,
  exampleCourse,
  exampleTeam,
  sample,
  roles,
} from '../src/domain.js'

const base = 'http://127.0.0.1:3510'
const input = {
  name: 'Teste de Emissão',
  cpf: '52998224725',
  company: 'Empresa interna',
  issued: '2026-04-13',
  conclusion: '2026-04-10',
}
function data(t) {
  const path = mkdtempSync(join(tmpdir(), 'eprest-test-')),
    db = new Store(path, base)
  t.after(() => {
    if (db.db.isOpen) db.db.close()
    rmSync(path, { recursive: true, force: true })
  })
  const owner = db.addUser({ email: 'teste@example.test', name: 'Teste', password: 'somente em teste' }, true)
  db.save('people', {
    name: 'Profissional de Teste',
    qualification: 'Engenheira',
    credentials: [{ label: 'Conselho A' }, { label: 'Conselho B' }],
  })
  const p = db.people()[0]
  const draft = db.courses()[0]
  db.save('courses', {
    ...draft,
    team: [{ id: p.id, role: roles[2], all: false, credentials: [p.credentials[0].id] }],
  })
  const course = db.courses()[0]
  return { path, db, owner, p, course, row: { ...input, course: course.id } }
}
test('CPF e datas de calendário', () => {
  assert.equal(cpf('529.982.247-25'), input.cpf)
  for (const v of ['11111111111', '1234', '52998224724']) assert.throws(() => cpf(v))
  assert.equal(date('29/02/2024'), '2024-02-29')
  assert.throws(() => date('31/04/2026'))
  assert.throws(() => student({ ...input, issued: '2026-04-09' }))
  assert.equal(expires('2024-02-29', 12), '2025-02-28')
  assert.equal(expires('2025-01-31', 1), '2025-02-28')
  assert.equal(expires('2026-01-20', 0), null)
  assert.equal(status({ expires: '2026-01-31' }, '2026-01-01'), 'A vencer')
  assert.equal(status({ expires: '2026-01-31' }, '2026-01-31'), 'A vencer')
  assert.equal(status({ expires: '2026-01-31' }, '2026-02-01'), 'Vencido')
  assert.equal(status({ expires: '2026-01-31', suspended: 1 }, '2026-02-01'), 'Suspenso')
})
test('Curso controla duração, validade e credenciais. Histórico e PDF permanecem após reinício', async (t) => {
  const { path, db, owner, p, course, row } = data(t)
  const prepared = db.prepare([{ ...row, minutes: 30, months: 1, team: [], topics: ['tentativa'] }], false)
  const r = prepared.entries[0].record
  assert.equal(r.course.minutes, 480)
  assert.equal(r.expires, '2028-04-10')
  assert.equal(r.course.topics.length, 7)
  assert.deepEqual(r.course.team[0].credentials, ['Conselho A'])
  assert.ok(!JSON.stringify(r).includes(input.company))
  const {
    codes: [code],
  } = await db.issue(prepared, owner)
  const file = db.download(code)
  const loaded = await PDFDocument.load(file)
  assert.equal(loaded.getPageCount(), 2)
  for (const page of loaded.getPages()) assert.ok(page.getWidth() > page.getHeight())
  assert.throws(() => db.save('people', { ...p, credentials: [p.credentials[1]] }), /curso/)
  db.save('courses', { ...course, minutes: 60, months: 0, team: [{ id: p.id, role: roles[0], all: true }] })
  db.save('people', { ...p, credentials: [...p.credentials, { label: 'Conselho C' }] })
  assert.equal(db.getCourse(course.id).team[0].credentials.length, 3)
  db.db.close()
  const again = new Store(path, base)
  try {
    assert.deepEqual(again.download(code), file)
    assert.equal(again.detail(code).model.minutes, 480)
    assert.equal(again.detail(code).company, input.company)
    assert.equal(again.history({ q: 'interna' }).total, 1)
    assert.equal(again.history({ q: input.cpf }).rows[0].cpf, '***.982.247-**')
    const publicData = JSON.stringify(again.verify(code))
    for (const privateField of [input.cpf, input.company, input.name, 'Conselho A'])
      assert.ok(!publicData.includes(privateField))
    assert.match(again.prepare([row], false).results[0].error, /Já existe/)
  } finally {
    again.db.close()
  }
})
test('Lote, acesso do Owner, suspensão, reativação e ZIP sem suspenso', async (t) => {
  const { db, owner } = data(t)
  const admin = db.addUser({ name: 'Admin', email: 'auxiliar@example.test', password: 'teste de senha' })
  const batch = db.prepare(
    [
      { ...input, course: 'NR35' },
      { ...input, cpf: '11144477735', course: 'Trabalho em Altura' },
    ],
    true,
  )
  const { batch: id, codes } = await db.issue(batch, admin)
  assert.notEqual(codes[0], codes[1])
  const code = codes[0],
    body = { suspend: true, reason: 'Motivo restrito' }
  assert.throws(() => db.suspend(code, body, admin), /Owner/)
  assert.throws(() => db.suspend(code, { suspend: true }, owner), /motivo/)
  db.suspend(code, body, owner)
  assert.equal(db.verify(code).status, 'Suspenso')
  assert.ok(!JSON.stringify(db.verify(code)).includes(body.reason))
  assert.throws(() => db.download(code), /suspenso/)
  assert.equal(Object.keys(unzipSync(db.zip(id))).length, 1)
  db.suspend(code, { suspend: false, reason: 'Resolvido' }, owner)
  assert.equal(db.detail(code).events.length, 3)
  assert.equal(Object.keys(unzipSync(db.zip(id))).length, 2)
})
test('Revisão desatualizada, duplicata e lote com erro nunca gravam parcialmente', async (t) => {
  const { db, owner, row, course } = data(t)
  const dup = [
    { ...input, course: 'nr35' },
    { ...input, course: 'NR-35' },
  ]
  const invalid = db.prepare(dup, true)
  assert.match(invalid.results[1].error, /repetidos/)
  await assert.rejects(db.issue(invalid, owner))
  const before = db.prepare([row], false)
  db.save('courses', { ...course, months: 6 })
  await assert.rejects(db.issue(before, owner), /mudou/)
  assert.equal(db.history({}).total, 0)
  const race = db.prepare([{ ...input, course: 'nr35', cpf: '11144477735' }, ...dup.slice(0, 1)], true)
  await db.issue(db.prepare([row], false), owner)
  await assert.rejects(db.issue(race, owner), /duplicado/)
  assert.equal(db.history({}).total, 1)
})
test('CSV com acentos, data única, colunas obrigatórias e limite de 100', async () => {
  const header = 'Nome;CPF;Curso;Data;Empresa\n'
  const line = 'João Teste;52998224725;NR35;13/04/2026;Interna\n'
  const r = (await readRows(Buffer.from(header + line), 'csv'))[0]
  assert.equal(r.name, 'João Teste')
  assert.equal(r.issued, r.conclusion)
  await assert.rejects(readRows(Buffer.from(header + line.repeat(101)), 'csv'), /100/)
  await assert.rejects(readRows(Buffer.from('Nome,CPF\nA,B'), 'csv'), /Curso/)
  await assert.rejects(readRows(Buffer.from('Nome,CPF,Curso,Data,Validade\nA,B,C,D,1'), 'csv'), /Coluna/)
})
test('Excel conserva zero inicial perdido na célula numérica e recusa fórmula', async () => {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await template('xlsx'))
  const sheet = book.worksheets[0]
  sheet.addRow(['João Lima', 1234567890, 'NR-35', new Date('2026-04-10'), new Date('2026-04-13')])
  sheet.addRow([{ formula: 'A2', result: 'x' }, 1234567890, 'NR35', '15/05/2026', '16/05/2026'])
  const rows = await readRows(Buffer.from(await book.xlsx.writeBuffer()), 'xlsx')
  assert.equal(rows[0].cpf, '01234567890')
  assert.equal(rows[0].conclusion, '2026-04-10')
  assert.match(rows[1].error, /fórmulas/)
})
test('O modelo comporta três profissionais e recusa transbordamento do verso', () => {
  const r = sample({ ...exampleCourse, team: Array(3).fill(exampleTeam[0]) })
  assert.equal(layout(r, base, true).length, 2)
  assert.throws(
    () => layout({ ...r, course: { ...r.course, topics: Array(55).fill('Item') } }, base, true),
    /programa/,
  )
})
