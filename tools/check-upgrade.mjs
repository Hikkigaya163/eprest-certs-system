import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'

// Compare in primary key order, one row at a time. Never print account fields or certificate data.
function verify(original, current) {
  const before = new DatabaseSync(original, { readOnly: true })
  let after
  try {
    after = new DatabaseSync(current, { readOnly: true })
    for (const db of [before, after]) {
      db.exec('PRAGMA busy_timeout=5000; BEGIN')
      if (
        db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()
      )
        throw Error('Falha na integridade do banco.')
    }
    after.prepare('SELECT id, width, height, png FROM logos LIMIT 0').get()
    const totals = {}
    const tables = ['users', 'persons', 'courses', 'certs', 'events']
    if (before.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='logos'").get())
      tables.push('logos')
    for (const table of tables) {
      const sql = 'SELECT * FROM ' + table + ' ORDER BY 1'
      const rows = after.prepare(sql).iterate()
      let n = 0
      for (const row of before.prepare(sql).iterate()) {
        if (!isDeepStrictEqual(row, rows.next().value)) throw Error('Divergência em ' + table)
        n++
      }
      if (!rows.next().done) throw Error('Novos registros em ' + table)
      totals[table] = n
    }
    console.log('Integridade e conteúdo conferidos, inclusive PDFs.', JSON.stringify(totals))
  } finally {
    after?.close()
    before.close()
  }
}

async function trial(data) {
  const origin = 'http://127.0.0.1:38137'
  const child = spawn(process.execPath, ['eprest.cjs'], {
    env: {
      ...process.env,
      DADOS: data,
      HOST_EP: '127.0.0.1',
      PORT: '38137',
      URL_PUBLICA: origin,
      PROXY_CONFIAVEL: '0',
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const exited = once(child, 'exit')
  try {
    const ready = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(15000) }).then(([s]) =>
        s.toString().includes('EPREST Certificados v0.2.1'),
      ),
      exited.then(() => false),
    ])
    if (!ready) throw Error('Falha ao iniciar a v0.2.1 na cópia.')
    for (const path of ['/health', '/api/brand', '/app.js', '/api/state']) {
      const res = await fetch(origin + path, { signal: AbortSignal.timeout(5000) })
      if (res.status !== (path === '/api/state' ? 401 : 200)) throw Error('Resposta inesperada em ' + path)
      if (path === '/app.js' && !(await res.text()).includes('v0.2.1'))
        throw Error('Versão inesperada da interface.')
      if (path === '/health' && !(await res.json()).ok) throw Error('Serviço indisponível.')
      if (path === '/api/brand' && !Object.hasOwn(await res.json(), 'logoId'))
        throw Error('Marca indisponível.')
    }
    console.log('Teste isolado da v0.2.1 concluído.')
  } finally {
    child.kill()
    await exited
  }
}

const [, , mode, backup] = process.argv
if (!backup || !['--trial', '--check'].includes(mode))
  throw Error('Use --trial ou --check e informe o backup do painel.')
process.umask(0o077)
const folder = mkdtempSync(join(tmpdir(), 'eprest-check-'))
try {
  // Read an offline backup from tools/backup.js. SQLite may need temporary WAL files.
  const reference = join(folder, 'reference.sqlite')
  copyFileSync(backup, reference)
  const data = mode === '--trial' ? join(folder, 'trial') : process.env.DADOS || 'dados'
  const database = join(data, 'eprest.sqlite')
  if (mode === '--trial') {
    mkdirSync(data)
    copyFileSync(reference, database)
    await trial(data)
  }
  verify(reference, database)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
