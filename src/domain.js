import { randomBytes, randomUUID } from 'node:crypto'

export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function requireThat(condition, message, status) {
  if (!condition) throw new Problem(message, status)
}
const localCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
export const today = () => localCalendar.format(new Date())
export const br = (d) => (d ? d.split('-').reverse().join('/') : 'Sem vencimento')
export const key = (x) =>
  String(x ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
export function field(v, n, max, optional = false) {
  const s = String(v ?? '')
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()
  requireThat(optional || s, 'Informe ' + n + '.')
  requireThat(s.length <= max, n + ' deve ter até ' + max + ' caracteres.')
  requireThat(!/[\p{Cc}\p{Cf}]/u.test(s), n + ' contém caracteres de controle.')
  return s
}
export function fullName(v) {
  const s = field(v, 'nome completo', 120)
  requireThat(
    s.split(' ').filter((w) => /\p{L}/u.test(w)).length >= 2 && !/[0-9]/.test(s),
    'Informe nome e sobrenome, sem números.',
  )
  return s
}
export function cpf(v) {
  const s = String(v ?? '').replace(/[.\s-]/g, '')
  requireThat(/^\d{11}$/.test(s) && !/^(\d)\1+$/.test(s), 'CPF inválido. Confira os 11 dígitos.')
  for (let i = 9; i < 11; i++) {
    let sum = 0
    for (let j = 0; j < i; j++) sum += Number(s[j]) * (i + 1 - j)
    requireThat(((10 * sum) % 11) % 10 === Number(s[i]), 'CPF inválido. Confira os dígitos verificadores.')
  }
  return s
}
export const mask = (c) => '***.' + c.slice(3, 6) + '.' + c.slice(6, 9) + '-**'
export const formatCPF = (c) => c.replace(/^(\d{3})(\d{3})(\d{3})(\d\d)$/, '$1.$2.$3-$4')
export function date(v, label) {
  const s = String(v ?? '')
    .trim()
    .replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, (_, d, m, y) =>
      [y, m.padStart(2, '0'), d.padStart(2, '0')].join('-'),
    )
  requireThat(
    /^(19|20|21)\d\d-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s,
    'Data de ' + label + ' inválida.',
  )
  return s
}
export function expires(d, months) {
  if (!months) return null
  const [y, m, day] = d.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0))
  last.setUTCDate(Math.min(day, last.getUTCDate()))
  return last.toISOString().slice(0, 10)
}
export function status(record, now = today()) {
  if (record.suspended) return 'Suspenso'
  if (!record.expires) return 'Válido'
  const days = (Date.parse(record.expires) - Date.parse(now)) / 86400000
  return days < 0 ? 'Vencido' : days <= 30 ? 'A vencer' : 'Válido'
}
export const duration = (mins) =>
  [Math.floor(mins / 60) ? Math.floor(mins / 60) + ' h' : '', mins % 60 ? (mins % 60) + ' min' : '']
    .filter(Boolean)
    .join(' ')
export const validity = (m) => (m ? m + (m === 1 ? ' mês' : ' meses') : 'Sem prazo')
export const roles = ['Instrutor', 'Responsável técnico', 'Instrutor e responsável técnico']
export function instructor(data, old) {
  const name = fullName(data.name),
    qualification = field(data.qualification, 'qualificação', 95)
  requireThat(Array.isArray(data.credentials) && data.credentials.length, 'Inclua pelo menos uma credencial.')
  const credentials = data.credentials.map((c) => ({
    id: old?.credentials.find((x) => x.id === c.id)?.id || randomUUID(),
    label: field(c.label, 'credencial', 85),
  }))
  requireThat(
    new Set(credentials.map((c) => key(c.label))).size === credentials.length &&
      new Set(credentials.map((c) => c.id)).size === credentials.length,
    'Há credenciais repetidas.',
  )
  return { name, qualification, credentials }
}
export function course(data, people, allowDraft = false) {
  const code = field(data.code, 'código do curso', 24).toUpperCase()
  requireThat(
    /^[A-Z0-9][A-Z0-9._/-]*$/.test(code),
    'Use letras sem acento, números, ponto, barra, hífen ou sublinhado no código.',
  )
  const { minutes, months } = data
  requireThat(
    Number.isInteger(minutes) && minutes > 0 && minutes <= 600000,
    'Informe a duração em horas e minutos.',
  )
  requireThat(
    Number.isInteger(months) && months >= 0 && months <= 1200,
    'Informe a validade em meses ou escolha sem vencimento.',
  )
  const topics = Array.isArray(data.topics)
    ? data.topics.map((t) => field(t, 'tópico', 420)).filter(Boolean)
    : []
  requireThat(topics.length, 'Inclua o conteúdo programático.')
  const team = data.team
  requireThat(
    Array.isArray(team) && (allowDraft || team.length > 0) && team.length <= 3,
    'Selecione de 1 a 3 profissionais para a frente.',
  )
  requireThat(
    new Set(team.map((t) => t.id)).size === team.length,
    'Use a função dupla para o mesmo profissional.',
  )
  const result = {
    code,
    name: field(data.name, 'nome do curso', 170),
    standard: field(data.standard, 'norma', 50, true),
    item: field(data.item, 'item da norma', 60, true),
    minutes,
    months,
    location: field(data.location, 'local do treinamento', 185),
    issuer: field(data.issuer, 'instituição', 180),
    contact: field(data.contact, 'dados da instituição', 160, true),
    topics,
    team: team.map((t) => {
      const person = people.find((p) => p.id === t.id)
      requireThat(person && roles.includes(t.role), 'Selecione o profissional e a função.')
      const ids = t.all === true ? [] : Array.isArray(t.credentials) ? [...new Set(t.credentials)] : []
      requireThat(
        t.all === true || (ids.length && ids.every((id) => person.credentials.some((c) => c.id === id))),
        'Selecione as credenciais de ' + person.name + '.',
      )
      return { id: t.id, role: t.role, all: t.all === true, credentials: ids }
    }),
  }
  requireThat(allowDraft || result.team.some((p) => p.role !== roles[1]), 'Inclua um instrutor no curso.')
  requireThat(
    result.team.filter((p) => p.role !== roles[0]).length <= 1,
    'Escolha apenas um responsável técnico.',
  )
  return result
}
export function resolveCourse(model, people) {
  requireThat(model.team.length, 'Configure a equipe em Cursos antes de emitir.')
  const team = model.team.map((t) => {
    const p = people.find((x) => x.id === t.id)
    requireThat(p, 'Revise a equipe do curso.')
    const credentials = p.credentials.filter((c) => t.all || t.credentials.includes(c.id)).map((c) => c.label)
    requireThat(
      credentials.length && (t.all || credentials.length === t.credentials.length),
      'Revise as credenciais em Cursos.',
    )
    return {
      name: p.name,
      qualification: p.qualification,
      role: t.role,
      credentials,
      version: p.version,
      id: p.id,
    }
  })
  return { ...model, team }
}
export function student(input) {
  const name = fullName(input.name),
    number = cpf(input.cpf)
  const conclusion = date(input.conclusion, 'conclusão'),
    issued = date(input.issued, 'emissão')
  requireThat(issued >= conclusion, 'A emissão deve ocorrer na conclusão ou depois dela.')
  requireThat(issued <= today(), 'A emissão não pode ser futura.')
  return { name, cpf: number, issued, conclusion, company: field(input.company, 'empresa', 160, true) }
}
export function generateID() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  return Array.from(randomBytes(16), (b) => chars[b % 32])
    .join('')
    .match(/.{4}/g)
    .join('-')
}
export const exampleCourse = {
  code: 'NR-35',
  name: 'Trabalho em Altura',
  standard: 'NR-35',
  item: '35.4.2.1',
  minutes: 480,
  months: 24,
  location: 'Alameda São Caetano, 1402 – Santo André, SP',
  issuer: 'EPREST – Escola da Prevenção em Segurança do Trabalho',
  contact: 'CNPJ 45.974.031/0001-81  •  (11) 4473-1319  •  www.eprest.org',
  topics: [
    'Normas e regulamentos aplicáveis ao trabalho em altura.',
    'Análise de riscos e condições impeditivas.',
    'Riscos potenciais inerentes ao trabalho em altura e medidas de prevenção e controle.',
    'Sistemas, equipamentos e procedimentos de proteção coletiva.',
    'Equipamentos de proteção individual para trabalho em altura, seleção, inspeção, conservação e limitações de uso.',
    'Acidentes típicos em trabalho em altura.',
    'Condutas em situações de emergência, incluindo noções de técnicas de resgate e primeiros socorros.',
  ],
  team: [],
}
export const exampleTeam = [
  {
    name: 'Gabriela Martins',
    qualification: 'Engenheira de Segurança do Trabalho',
    role: roles[2],
    credentials: ['CREA-SP 000000 • Exemplo', 'CRT-SP 000000 • Exemplo'],
  },
]
export function sample(model) {
  return {
    name: 'Marina Andrade Costa',
    cpf: '00000000000',
    issued: '2026-04-13',
    conclusion: '2026-04-10',
    expires: expires('2026-04-10', model.months),
    course: model,
  }
}
