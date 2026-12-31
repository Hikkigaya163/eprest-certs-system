import Workbook from 'exceljs/lib/doc/workbook.js'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
import { key, Problem, requireThat } from './domain.js'

const columns = ['Nome', 'CPF', 'Curso', 'Conclusão', 'Emissão', 'Empresa']
const synonyms = {
  nome: 'name',
  nomecompleto: 'name',
  aluno: 'name',
  nomedoaluno: 'name',
  cpf: 'cpf',
  curso: 'course',
  codigodocurso: 'course',
  codigocurso: 'course',
  nomedocurso: 'course',
  codcurso: 'course',
  conclusao: 'conclusion',
  datadeconclusao: 'conclusion',
  dataconclusao: 'conclusion',
  emissao: 'issued',
  datadeemissao: 'issued',
  dataemissao: 'issued',
  data: 'date',
  empresa: 'company',
}
export const limit = 100
export async function template(ext) {
  if (ext === 'csv') return Buffer.from('\uFEFF' + columns.join(';') + '\r\n')
  const book = new Workbook()
  const sheet = book.addWorksheet('Emissões', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = columns.map((header, i) => ({
    header,
    width: [40, 22, 22, 20, 20, 36][i],
    style: { numFmt: [3, 4].includes(i) ? 'dd/mm/yyyy' : '@' },
  }))
  sheet.autoFilter = 'A1:F1'
  const header = sheet.getRow(1)
  header.height = 27
  header.eachCell((cell) => {
    cell.font = { name: 'Calibri', bold: true, size: 12, color: { argb: 'FFFFFFFF' } }
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF092746' } }
    cell.border = { bottom: { style: 'medium', color: { argb: 'FFFFBE2B' } } }
  })
  return Buffer.from(await book.xlsx.writeBuffer())
}
function value(v) {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString().slice(0, 10) : 'inválida'
  if (v && typeof v === 'object') {
    if (v.richText) return v.richText.map((part) => part.text).join('')
    throw new Problem('Use valores simples, sem fórmulas, links ou erros de célula.')
  }
  return v ?? ''
}
function checkBook(bytes) {
  let n = 0,
    sum = 0
  unzipSync(bytes, {
    filter: (entry) => {
      n++
      sum += entry.originalSize
      requireThat(
        n <= 200 && sum <= 12 * 1024 * 1024 && !/(vbaProject|externalLinks|embeddings)/i.test(entry.name),
        'Use uma planilha simples, sem macros ou vínculos externos, com até 100 alunos.',
      )
      return false
    },
  })
}
export async function readRows(bytes, ext) {
  requireThat(['csv', 'xlsx'].includes(ext), 'Envie um CSV ou uma planilha do Excel (.xlsx).')
  requireThat(bytes.length && bytes.length <= 2 * 1024 * 1024, 'Escolha um arquivo de até 2 MB.')
  const rows = []
  try {
    if (ext === 'xlsx') {
      checkBook(bytes)
      const book = new Workbook()
      await book.xlsx.load(bytes, {
        ignoreNodes: [
          'picture',
          'drawing',
          'hyperlinks',
          'conditionalFormatting',
          'dataValidations',
          'mergeCells',
        ],
      })
      const sheets = book.worksheets.filter((s) => s.actualRowCount)
      requireThat(sheets.length === 1, 'Use uma única aba preenchida.')
      requireThat(
        sheets[0].columnCount <= 32 && sheets[0].rowCount <= 5000,
        'Remova colunas e linhas excedentes da planilha.',
      )
      sheets[0].eachRow((row, i) => rows.push({ i, raw: row.values.slice(1) }))
    } else {
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = new TextDecoder('windows-1252').decode(bytes)
      }
      const first = text.split(/\r?\n/).find((l) => l.trim()) || ''
      const delimiter = [';', ',', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]
      for (const [k, raw] of parse(text, {
        bom: true,
        relax_column_count: true,
        delimiter,
        trim: true,
        max_record_size: 8192,
      }).entries())
        rows.push({ i: k + 1, raw })
    }
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('Arquivo ilegível. Salve no formato do modelo e tente de novo.')
  }
  const data = rows.filter((r) => r.raw.some((v) => v != null && String(v).trim()))
  requireThat(data.length >= 2, 'Preencha o cabeçalho e pelo menos um aluno.')
  requireThat(data.length <= limit + 1, 'Divida a lista em lotes de até ' + limit + ' alunos.')
  const head = Array.from(data.shift().raw, (v) => {
    const k = key(value(v))
    const col = Object.hasOwn(synonyms, k) ? synonyms[k] : null
    requireThat(
      col || !String(v ?? '').trim(),
      'Coluna desconhecida. Use apenas os campos do modelo ou uma coluna Data.',
    )
    return col
  })
  const active = head.filter(Boolean)
  requireThat(new Set(active).size === active.length, 'Há colunas repetidas no cabeçalho.')
  requireThat(
    ['name', 'cpf', 'course'].every((c) => head.includes(c)) &&
      (head.includes('date') || (head.includes('issued') && head.includes('conclusion'))),
    'Use Nome, CPF, Curso, Conclusão e Emissão. A coluna Data pode substituir as duas datas.',
  )
  requireThat(
    !head.includes('date') || !(head.includes('issued') || head.includes('conclusion')),
    'Escolha Data ou as duas datas separadas.',
  )
  return data.map(({ i, raw }) => {
    const item = { row: i }
    try {
      raw.forEach((v, j) => {
        if (v == null || v === '') return
        const col = head[j]
        requireThat(col, 'Há um valor em coluna sem cabeçalho.')
        let cell = value(v)
        if (col === 'cpf' && typeof cell === 'number' && Number.isInteger(cell) && cell >= 0)
          cell = String(cell).padStart(11, '0')
        item[col] = String(cell).trim()
      })
      if (head.includes('date')) item.issued = item.conclusion = item.date
    } catch (e) {
      item.error = e.message
    }
    return item
  })
}
