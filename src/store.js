import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { zipSync } from 'fflate'
import {
  exampleCourse,
  exampleTeam,
  course,
  resolveCourse,
  generateID,
  student,
  instructor,
  status,
  sample,
  mask,
  key,
  field,
  requireThat,
  Problem,
  today,
  expires,
} from './domain.js'
import { encodeLogo } from './logo.js'
import { layout, pdf } from './layout.js'

const json = JSON.stringify
const parse = JSON.parse
export function hash(password, salt = randomBytes(16).toString('hex')) {
  return (
    salt + ':' + scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 67108864 }).toString('hex')
  )
}
export function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const [local, domain] = email.split('@')
  requireThat(
    email.length <= 254 &&
      local.length <= 64 &&
      /^[a-z0-9.!#$%&'*+/=?^_{}~|-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(email) &&
      !local.startsWith('.') &&
      !local.endsWith('.') &&
      !email.includes('..') &&
      domain.split('.').every((x) => x.length <= 63 && !x.startsWith('-') && !x.endsWith('-')),
    'Informe um e-mail válido.',
  )
  return email
}
function passwordRule(s) {
  requireThat(
    typeof s === 'string' && s.length >= 12 && s.length <= 256 && s.trim().length >= 12,
    'A senha deve ter entre 12 e 256 caracteres.',
  )
}
function matches(s, passwordHash) {
  const valid = typeof s === 'string' && s.length <= 256
  const result = hash(valid ? s : '', passwordHash?.split(':')[0])
  return valid && !!passwordHash && timingSafeEqual(Buffer.from(result), Buffer.from(passwordHash))
}
// Reuse the Alpha column so migration keeps account IDs, audit records and password hashes.
const userColumns = 'id,name,username AS email,role,active'
const safe = (row) => ({ ...row, cpf: mask(row.cpf), status: status(row) })
const summaryFields =
  'code,name,cpf,company,course,courseCode,courseName,conclusion,issued,expires,suspended,batch,created'
const decode = (row) => row && { ...parse(row.data), id: row.id, version: row.version }
export class Store {
  constructor(folder, base) {
    this.base = base
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'eprest.sqlite'))
    this.db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;',
    )
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,username TEXT UNIQUE,pass TEXT,role TEXT,active INTEGER DEFAULT 1);' +
        'CREATE TABLE IF NOT EXISTS logos(id INTEGER PRIMARY KEY, width INTEGER, height INTEGER, png BLOB);' +
        'CREATE TABLE IF NOT EXISTS persons(id TEXT PRIMARY KEY,version INTEGER,data TEXT);' +
        'CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY,version INTEGER,data TEXT,slug TEXT UNIQUE);' +
        'CREATE TABLE IF NOT EXISTS certs(code TEXT PRIMARY KEY,name TEXT,cpf TEXT,company TEXT,course TEXT,courseCode TEXT,courseName TEXT,conclusion TEXT,issued TEXT,expires TEXT,suspended INTEGER DEFAULT 0,batch TEXT,created TEXT,snapshot TEXT,pdf BLOB NOT NULL, UNIQUE(cpf,course,conclusion));' +
        'CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT REFERENCES certs(code),actor TEXT,action TEXT,reason TEXT,created TEXT);' +
        'CREATE INDEX IF NOT EXISTS batch_index ON certs(batch); CREATE INDEX IF NOT EXISTS action_index ON events(code);',
    )
    if (!this.one('SELECT id FROM courses'))
      this.run(
        'INSERT INTO courses VALUES(?,1,?,?)',
        randomUUID(),
        json(exampleCourse),
        key(exampleCourse.code),
      )
  }
  one(sql, ...args) {
    return this.db.prepare(sql).get(...args)
  }
  all(sql, ...args) {
    return this.db.prepare(sql).all(...args)
  }
  run(sql, ...args) {
    return this.db.prepare(sql).run(...args)
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  // A new row selects a logo. A null row restores the built-in artwork.
  // Prior images are referenced by ID from immutable certificate snapshots.
  activeLogo() {
    const latest = this.one('SELECT id,width,height FROM logos ORDER BY id DESC LIMIT 1')
    return latest?.width ? { ...latest } : null
  }
  logoBytes(id) {
    const row = this.one('SELECT png FROM logos WHERE id=?', id)
    requireThat(row?.png, 'Logotipo não encontrado.', 404)
    return Buffer.from(row.png)
  }
  changeLogo(user, bytes) {
    requireThat(this.user(user.id)?.role === 'Owner', 'Acesso restrito ao Owner.', 403)
    if (bytes === null) {
      if (this.activeLogo()) this.run('INSERT INTO logos DEFAULT VALUES')
      return null
    }
    const { width, height, png } = encodeLogo(bytes)
    this.run('INSERT INTO logos(width,height,png) VALUES(?,?,?)', width, height, png)
    return this.activeLogo()
  }
  hasUser() {
    return !!this.one('SELECT id FROM users')
  }
  user(id) {
    return this.one('SELECT ' + userColumns + ' FROM users WHERE id=? AND active=1', id)
  }
  addUser(body, first = false) {
    if (first) requireThat(!this.hasUser(), 'O primeiro acesso já foi configurado.', 409)
    const username = normalizeEmail(body.email),
      name = field(body.name, 'nome', 70)
    passwordRule(body.password)
    requireThat(
      !this.one('SELECT id FROM users WHERE username=? COLLATE NOCASE', username),
      'Este e-mail já está cadastrado.',
      409,
    )
    const id = randomUUID()
    this.run(
      'INSERT INTO users(id,name,username,pass,role) VALUES(?,?,?,?,?)',
      id,
      name,
      username,
      hash(body.password),
      first ? 'Owner' : 'Admin',
    )
    return this.user(id)
  }
  migrateIdentity(previous, email) {
    const address = normalizeEmail(email)
    const old = this.one('SELECT id FROM users WHERE username=?', previous)
    requireThat(old, 'Usuário da versão anterior não encontrado.')
    requireThat(
      !this.one('SELECT id FROM users WHERE username=? COLLATE NOCASE AND id<>?', address, old.id),
      'Este e-mail já está cadastrado.',
    )
    this.run('UPDATE users SET username=? WHERE id=?', address, old.id)
  }
  login(body) {
    let email
    try {
      email = normalizeEmail(body.email)
    } catch {
      email = ''
    }
    const u = this.one('SELECT id,pass FROM users WHERE username=? COLLATE NOCASE AND active=1', email)
    requireThat(matches(body.password, u?.pass) && u, 'E-mail ou senha incorretos.', 401)
    return this.user(u.id)
  }
  changePassword(id, current, password) {
    const row = this.one('SELECT pass FROM users WHERE id=? AND active=1', id)
    requireThat(matches(current, row?.pass), 'A senha atual está incorreta.')
    requireThat(password !== current, 'Escolha uma senha diferente da atual.')
    passwordRule(password)
    this.run('UPDATE users SET pass=? WHERE id=?', hash(password), id)
  }
  toggleAdmin(id, active) {
    requireThat(typeof active === 'boolean' && typeof id === 'string', 'Conta inválida.')
    requireThat(
      this.run("UPDATE users SET active=? WHERE id=? AND role='Admin'", Number(active), id).changes === 1,
      'Escolha uma conta de administrador.',
    )
  }
  people() {
    return this.all('SELECT * FROM persons ORDER BY rowid DESC').map(decode)
  }
  courses() {
    return this.all('SELECT * FROM courses ORDER BY rowid DESC').map(decode)
  }
  state(user) {
    const courses = this.courses(),
      people = this.people()
    return {
      user,
      today: today(),
      logoId: this.activeLogo()?.id ?? null,
      base: this.base,
      people,
      courses,
      defaults: {
        issuer: exampleCourse.issuer,
        contact: exampleCourse.contact,
        location: exampleCourse.location,
      },
      users: user.role === 'Owner' ? this.all('SELECT ' + userColumns + ' FROM users ORDER BY rowid') : [],
    }
  }
  save(kind, input) {
    const isCourse = kind === 'courses',
      table = isCourse ? 'courses' : 'persons'
    const old = input.id ? decode(this.one('SELECT * FROM ' + table + ' WHERE id=?', String(input.id))) : null
    requireThat(
      !input.id || (old && input.version === old.version),
      'Este cadastro mudou. Recarregue a página.',
      409,
    )
    const id = old?.id || randomUUID(),
      version = (old?.version || 0) + 1
    const people = this.people(),
      courses = this.courses()
    const data = isCourse ? course(input, people) : instructor(input, old)
    if (isCourse) {
      requireThat(
        !courses.some((c) => c.id !== id && key(c.code) === key(data.code)),
        'O código já identifica outro curso.',
      )
      layout(sample(resolveCourse(data, people)), this.base, true)
      this.run(
        'INSERT INTO courses VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,data=excluded.data,slug=excluded.slug',
        id,
        version,
        json(data),
        key(data.code),
      )
    } else {
      for (const c of courses.filter((c) => c.team.some((t) => t.id === id))) {
        try {
          const model = resolveCourse(
            c,
            people.map((p) => (p.id === id ? { ...data, id, version } : p)),
          )
          layout(sample(model), this.base, true)
        } catch (e) {
          throw new Problem('O curso ' + c.code + ' usa este cadastro. ' + e.message)
        }
      }
      this.run(
        'INSERT INTO persons VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,data=excluded.data',
        id,
        version,
        json(data),
      )
    }
    return { id, version }
  }
  getCourse(id) {
    const c = decode(this.one('SELECT * FROM courses WHERE id=?', String(id)))
    requireThat(c, 'Selecione um curso cadastrado.')
    return resolveCourse(c, this.people())
  }
  preview(input) {
    let model
    if (input.model) {
      const data = course(input.model, this.people(), true)
      model = data.team.length ? resolveCourse(data, this.people()) : { ...data, team: exampleTeam }
    } else if (input.sample) {
      const data = this.courses().find((c) => c.id === input.sample)
      requireThat(data, 'Selecione o curso.')
      model = data.team.length ? resolveCourse(data, this.people()) : { ...data, team: exampleTeam }
    } else model = this.getCourse(input.course)
    const r = sample(model)
    if (input.name?.trim()) r.name = field(input.name, 'nome', 120)
    if (/^\d{11}$/.test(input.cpf)) r.cpf = input.cpf
    if (/^\d{4}-\d\d-\d\d$/.test(input.conclusion) && Number.isFinite(Date.parse(input.conclusion))) {
      r.conclusion = input.conclusion
      r.expires = expires(r.conclusion, model.months)
    }
    if (/^\d{4}-\d\d-\d\d$/.test(input.issued)) r.issued = input.issued
    return layout({ ...r, brand: this.activeLogo() }, this.base, true)
  }
  prepare(rows, batch) {
    const brand = this.activeLogo()
    const people = this.people(),
      courses = this.courses(),
      seen = new Set(),
      entries = [],
      results = []
    for (const row of rows) {
      const result = {
        row: row.row || 1,
        name: String(row.name || '').slice(0, 120),
        course: String(row.course || '').slice(0, 160),
        company: String(row.company || '').slice(0, 160),
      }
      results.push(result)
      try {
        requireThat(!row.error, row.error)
        const { company, ...p } = student(row)
        Object.assign(result, {
          cpf: mask(p.cpf),
          name: p.name,
          company,
          issued: p.issued,
          conclusion: p.conclusion,
        })
        const k = key(row.course)
        const byCode = courses.find((c) => (batch ? key(c.code) === k : c.id === row.course))
        const same = batch ? courses.filter((c) => key(c.name) === k) : []
        requireThat(byCode || same.length <= 1, 'Nome ambíguo. Use o código do curso.')
        const selected = byCode || same[0]
        requireThat(selected, 'Curso não encontrado. Confira o código.')
        result.course = selected.code + ' · ' + selected.name
        const model = resolveCourse(selected, people)
        const unique = [p.cpf, model.id, p.conclusion]
        requireThat(!seen.has(json(unique)), 'CPF, curso e conclusão repetidos no arquivo.')
        requireThat(
          !this.one('SELECT code FROM certs WHERE cpf=? AND course=? AND conclusion=?', ...unique),
          'Já existe um certificado para este CPF, curso e conclusão.',
        )
        const record = {
          ...p,
          course: model,
          expires: expires(p.conclusion, model.months),
          code: generateID(),
          base: this.base,
          qrVersion: 1,
          artwork: 'editorial',
          brand,
        }
        layout(record, this.base)
        result.expires = record.expires
        seen.add(json(unique))
        entries.push({ record, company })
      } catch (e) {
        if (!(e instanceof Problem)) throw e
        result.error = e.message
      }
    }
    return { entries, results, batch }
  }
  log(code, user, action, reason = '') {
    this.run(
      'INSERT INTO events(code,actor,action,reason,created) VALUES(?,?,?,?,?)',
      code,
      user.name + ' (' + user.email + ')',
      action,
      reason,
      new Date().toISOString(),
    )
  }
  async issue(prepared, user) {
    const { entries, results } = prepared
    requireThat(entries.length && entries.length === results.length, 'Revise as linhas com erro.')
    const approved = entries[0].record.brand?.id
    const checkLogo = () =>
      requireThat(this.activeLogo()?.id === approved, 'O logotipo mudou. Revise a emissão novamente.', 409)
    checkLogo()
    const image = approved ? this.logoBytes(approved) : undefined
    const batch = prepared.batch ? randomUUID() : null
    // PDF generation never holds an open transaction while awaiting I/O.
    const files = []
    for (const { record } of entries) files.push(await pdf(layout(record, record.base), record.code, image))
    return this.transaction(() => {
      checkLogo()
      requireThat(this.user(user.id), 'Conta desativada.', 403)
      for (const [i, { record: r, company }] of entries.entries()) {
        const m = r.course
        requireThat(
          json(this.getCourse(m.id)) === json(m),
          'A configuração do curso mudou. Revise a emissão novamente.',
          409,
        )
        requireThat(
          !this.one(
            'SELECT code FROM certs WHERE cpf=? AND course=? AND conclusion=?',
            r.cpf,
            m.id,
            r.conclusion,
          ),
          'Certificado duplicado. Confira o histórico.',
          409,
        )
        this.run(
          'INSERT INTO certs(code,name,cpf,company,course,courseCode,courseName,conclusion,issued,expires,batch,created,snapshot,pdf) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          r.code,
          r.name,
          r.cpf,
          company,
          m.id,
          m.code,
          m.name,
          r.conclusion,
          r.issued,
          r.expires,
          batch,
          new Date().toISOString(),
          json(r),
          files[i],
        )
        this.log(r.code, user, batch ? 'Emitido em lote' : 'Emitido')
      }
      return { batch, codes: entries.map((e) => e.record.code) }
    })
  }
  history({ q = '', filter = '', page = 1, batch = '', course = '' }) {
    const term = key(q)
    const rows = this.all('SELECT ' + summaryFields + ' FROM certs ORDER BY rowid DESC')
    const counts = { Todos: rows.length, Válido: 0, 'A vencer': 0, Vencido: 0, Suspenso: 0 }
    const currentDate = today()
    const found = rows.filter((r) => {
      const state = status(r, currentDate)
      counts[state]++
      return (
        (!batch || r.batch === batch) &&
        (!filter || state === filter) &&
        (!course || course === r.course) &&
        (!term ||
          [r.name, r.cpf, r.company, r.code, r.courseName, r.courseCode].some((v) => key(v).includes(term)))
      )
    })
    const start = Math.max(0, Math.min((Number(page) || 1) - 1, Math.ceil(found.length / 15) - 1)) * 15
    return {
      counts,
      total: found.length,
      page: start / 15 + 1,
      rows: found.slice(start, start + 15).map(safe),
    }
  }
  detail(code) {
    const r = this.one('SELECT ' + summaryFields + ',snapshot FROM certs WHERE code=?', code)
    requireThat(r, 'Certificado não encontrado.', 404)
    const { snapshot, ...rest } = r,
      s = parse(snapshot)
    return {
      ...safe(rest),
      model: s.course,
      base: s.base,
      events: this.all('SELECT * FROM events WHERE code=? ORDER BY id DESC', code),
      pages: layout(
        s,
        s.qrVersion ? s.base : s.base + '/validar',
        false,
        !['modern', 'editorial'].includes(s.artwork),
      ),
    }
  }
  verify(code) {
    const r = this.one(
      'SELECT code,name,courseCode,courseName,issued,conclusion,expires,suspended FROM certs WHERE code=?',
      code,
    )
    requireThat(r, 'AUT ID não encontrado. Confira o código e tente novamente.', 404)
    return {
      code: r.code,
      holder: r.name
        .split(' ')
        .map((n) => n[0] + '.')
        .join(' '),
      course: r.courseCode + ' · ' + r.courseName,
      issued: r.issued,
      conclusion: r.conclusion,
      expires: r.expires,
      status: status(r),
    }
  }
  suspend(code, body, user) {
    requireThat(user.role === 'Owner', 'Apenas o Owner pode mudar a situação.', 403)
    const reason = field(body.reason, 'motivo', 500)
    requireThat(typeof body.suspend === 'boolean', 'Selecione uma ação.')
    return this.transaction(() => {
      const state = Number(body.suspend)
      const change = this.run(
        'UPDATE certs SET suspended=? WHERE code=? AND suspended<>?',
        state,
        code,
        state,
      )
      requireThat(change.changes, 'A situação mudou. Consulte o histórico.', 409)
      this.log(code, user, state ? 'Suspenso' : 'Reativado', reason)
      return { ok: true }
    })
  }
  download(code) {
    const r = this.one('SELECT pdf,suspended FROM certs WHERE code=?', code)
    requireThat(r, 'Certificado não encontrado.', 404)
    requireThat(!r.suspended, 'Certificado suspenso. A segunda via está bloqueada.', 409)
    return r.pdf
  }
  zip(id) {
    const rows = this.all('SELECT code,pdf FROM certs WHERE batch=? AND suspended=0 ORDER BY rowid', id)
    requireThat(rows.length, 'Nenhum PDF disponível neste lote.', 404)
    return zipSync(
      Object.fromEntries(
        rows.map((r, i) => [String(i + 1).padStart(3, '0') + '-EPREST-' + r.code + '.pdf', r.pdf]),
      ),
      { level: 0 },
    )
  }
}
