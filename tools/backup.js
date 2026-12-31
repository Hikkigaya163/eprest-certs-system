import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
const home = process.env.DADOS || 'dados'
const source = new DatabaseSync(join(home, 'eprest.sqlite'), { readOnly: true })
const folder = resolve(process.env.BACKUPS || 'backups')
mkdirSync(folder, { recursive: true, mode: 0o700 })
const file = join(folder, 'eprest-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite')
try {
  await backup(source, file)
  const copy = new DatabaseSync(file, { readOnly: true })
  try {
    if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw Error('Falha na verificação da cópia.')
    console.log(
      'Cópia verificada com',
      copy.prepare('SELECT count(*) AS n FROM certs').get().n,
      'certificado(s).',
    )
    console.log(file)
  } finally {
    copy.close()
  }
} finally {
  source.close()
}
