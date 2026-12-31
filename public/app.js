const $ = (s, p = document) => p.querySelector(s)
const $$ = (s, p = document) => [...p.querySelectorAll(s)]
const root = $('#root'),
  dialog = $('#dialog')
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (n) => `<svg class="icon" aria-hidden="true"><use href="/icons.svg#${n}"></use></svg>`
// Preferência local de apresentação. A prévia A4 usa apenas as cores do documento.
const colorPreference = matchMedia('(prefers-color-scheme: dark)')
const themeKey = 'eprest-tema'
let chosenTheme
try {
  chosenTheme = localStorage.getItem(themeKey)
} catch {
  /* Armazenamento opcional. */
}
function applyTheme() {
  const dark = chosenTheme === 'dark' || (chosenTheme !== 'light' && colorPreference.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  const button = $('.themeToggle')
  if (button) button.outerHTML = themeButton()
}
function themeButton() {
  const dark = document.documentElement.dataset.theme === 'dark'
  const label = dark ? 'Ativar modo claro' : 'Ativar modo escuro'
  return `<button type="button" class="themeToggle" aria-label="${label}" title="${label}">${icon(dark ? 'sun' : 'moon')}</button>`
}
applyTheme()
colorPreference.addEventListener('change', applyTheme)
root.addEventListener('click', (event) => {
  if (!event.target.closest('.themeToggle')) return
  chosenTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem(themeKey, chosenTheme)
  } catch {
    /* Funciona nesta sessão. */
  }
  applyTheme()
  $('.themeToggle').focus({ preventScroll: true })
})
let logoId = null
const logoURL = () => (logoId ? '/logo.png?v=' + logoId : '/eprest.png')
const logo = () => `<img src="${logoURL()}" class="logo" alt="EPREST Escola da Prevenção">`
const logoChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('eprest-logo') : null
function applyLogo(id) {
  logoId = id || null
  document.documentElement.toggleAttribute('data-custom-logo', !!logoId)
  $('link[rel="icon"]').href = logoId ? logoURL() : '/icon.svg'
  for (const img of $$('.logo')) img.src = logoURL()
}
async function refreshLogo() {
  const { logoId: id } = await api('brand')
  if (id === logoId) return
  applyLogo(id)
  if (!state) return
  state.logoId = id
  if ($('#brandForm') && !$('#brandFile').files.length) settings()
  if ($('.intro-sample')) refreshSample()
  if ($('#issue')) await studentPreview()
  if ($('#course')) await modelPreview()
}
function refreshSample() {
  const sample = $('.intro-sample')
  if (!sample) return
  const current = logoId
  if (!current) {
    sample.innerHTML = '<img src="/amostra.png" alt="Amostra NR-35">'
    return
  }
  api('preview', { sample: state.courses[0].id })
    .then((pages) => {
      if (sample.isConnected && current === logoId) sample.innerHTML = certSvg(pages[0])
    })
    .catch(() => {
      if (sample.isConnected) sample.replaceChildren()
    })
}
function brandingCard() {
  return `<section class="card stack branding">
    <div class="spread"><h2>Logotipo</h2>${logoId ? button('Restaurar original', 'rotate-ccw', 'reset-logo', 'plain') : ''}</div>
    <p>O logotipo aparece no login, no painel e nas duas páginas dos novos certificados. Os já emitidos mantêm a marca original.</p>
    <form id="brandForm">
      <div class="brandChoice">
        <div class="brandProof"><img alt="Prévia do logotipo" src="${logoURL()}"></div>
        <div class="brandPicker">
          <label class="btn" for="brandFile">${icon('upload')}Escolher imagem<input id="brandFile" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="brandHelp"></label>
          <small id="brandHelp">PNG, JPG ou WebP de até 2 MB.</small>
          <small>Use uma imagem visível em fundo branco.</small>
        </div>
      </div>
      <div role="alert" class="errors brandError" hidden></div>
      <div class="spread brandActions">
        <span id="brandStatus" role="status">${logoId ? 'Logotipo personalizado' : 'Logotipo original da EPREST'}</span>
        <div class="row">${button('Cancelar', 'x', 'discard-logo', 'plain', 'hidden')}${submit('Salvar logotipo', 'save', 'disabled')}</div>
      </div>
    </form>
  </section>`
}
// Decode supported raster formats locally. Only resized pixels are sent on explicit save.
async function prepareLogo(file) {
  if (!file || file.size > 2 * 1024 * 1024) throw Error('Escolha uma imagem de até 2 MB.')
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const tag = String.fromCharCode(...head)
  const valid =
    (file.type === 'image/png' && tag.startsWith('\x89PNG\r\n\x1a\n')) ||
    (file.type === 'image/jpeg' && tag.startsWith('\xff\xd8\xff')) ||
    (file.type === 'image/webp' && tag.startsWith('RIFF') && tag.slice(8) === 'WEBP')
  if (!valid) throw Error('Escolha um arquivo PNG, JPG ou WebP válido.')
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw Error('Não foi possível ler a imagem. Escolha outro arquivo.')
  }
  const canvas = document.createElement('canvas')
  const factor = Math.min(1, 1024 / bitmap.width, 480 / bitmap.height)
  canvas.width = Math.max(1, Math.round(bitmap.width * factor))
  canvas.height = Math.max(1, Math.round(bitmap.height * factor))
  const ctx = canvas.getContext('2d')
  try {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
  const h = new DataView(new ArrayBuffer(8))
  h.setUint32(0, canvas.width)
  h.setUint32(4, canvas.height)
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  return { src: canvas.toDataURL('image/png'), data: new File([h.buffer, rgba], 'logo.rgba') }
}
function wireLogoForm() {
  const form = $('#brandForm')
  if (!form) return
  const input = $('#brandFile'),
    status = $('#brandStatus'),
    proof = $('.brandProof img', form)
  const save = $('[type=submit]', form),
    discard = $('[data-action=discard-logo]', form)
  const error = $('.brandError', form)
  let pending
  input.addEventListener('change', async () => {
    const file = input.files[0]
    if (!file) return
    pending = null
    error.hidden = true
    save.disabled = true
    discard.hidden = false
    proof.src = logoURL()
    status.textContent = 'Preparando imagem…'
    try {
      const next = await prepareLogo(file)
      if (input.files[0] !== file || !form.isConnected) return
      pending = next.data
      proof.src = next.src
      status.textContent = file.name + ' · Prévia'
      save.disabled = false
    } catch (e) {
      if (input.files[0] !== file) return
      status.textContent = 'Nenhuma alteração salva'
      input.value = ''
      error.textContent = e.message
      error.hidden = false
    }
  })
  discard.addEventListener('click', () => {
    settings()
    $('#brandFile').focus()
  })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!pending || save.disabled) return
    save.disabled = input.disabled = discard.disabled = true
    const reset = $('[data-action=reset-logo]')
    if (reset) reset.disabled = true
    error.hidden = true
    try {
      await saveBrand('logo', pending)
    } catch (e) {
      error.textContent = e.message
      error.hidden = false
    } finally {
      save.disabled = input.disabled = discard.disabled = false
      if (reset) reset.disabled = false
    }
  })
}
async function saveBrand(path, data) {
  const result = await api(path, data)
  state.logoId = result.logoId
  applyLogo(result.logoId)
  logoChannel?.postMessage('updated')
  if ($('#brandForm')) settings()
  if ($('.intro-sample')) refreshSample()
  notify(result.logoId ? 'Logotipo atualizado.' : 'Logotipo original restaurado.')
}
const br = (d) => (d ? d.split('-').reverse().join('/') : 'Sem vencimento')
const duration = (m) =>
  [m >= 60 ? Math.floor(m / 60) + ' h' : '', m % 60 ? (m % 60) + ' min' : ''].filter(Boolean).join(' ')
const validity = (m) => (m ? m + (m === 1 ? ' mês' : ' meses') : 'Sem vencimento')
const select = (k, v) => (k === v ? ' selected' : '')
const checked = (b) => (b ? ' checked' : '')
const attr = (n, v) => n + '="' + esc(v) + '"'
const field = (title, body, help = '', extra = '') =>
  `<label class="field ${extra}"><span>${title}</span>${body}${help ? '<small>' + help + '</small>' : ''}</label>`
const input = (name, value = '', more = '') => `<input name="${name}" value="${esc(value)}" ${more}>`
const button = (text, i, act, cls = '', extra = '') =>
  `<button type="button" class="btn ${cls}" data-action="${act}" ${extra}>${icon(i)}${text}</button>`
const submit = (text, i = 'check', extra = '') =>
  `<button class="btn primary" type="submit" ${extra}>${icon(i)}${text}</button>`
const link = (text, i, url, cls = '') => `<a class="btn ${cls}" href="${url}">${icon(i)}${text}</a>`
const go = (text, i, route, cls = '') => link(text, i, '#' + route, cls)
const actionIcon = (title, i, act, attrs = '') =>
  button('', i, act, 'plain square', attr('title', title) + ' ' + attr('aria-label', title) + ' ' + attrs)
const note = (msg, type = '') =>
  `<div class="note ${type}">${icon(type === 'warning' ? 'circle-alert' : 'info')}<div>${msg}</div></div>`
const codeAttr = (value) => attr('data-id', value)
const errors = '<div class="errors" role="alert" hidden></div>'
const describe = (k, v) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`
const pill = (label, tone) => `<span class="pill ${tone}">${esc(label)}</span>`
const statuses = ['Todos', 'Válido', 'A vencer', 'Vencido', 'Suspenso']
const tones = ['blue', 'green', 'yellow', 'red', 'gray']
const badge = (s) => pill(s, tones[statuses.indexOf(s)])
let state = {},
  route = '',
  record = null,
  review = null,
  team = [],
  lastHistory = 0,
  previewSeq = 0,
  lastPage,
  notifyTimer,
  liveTimer
let filters = { q: '', page: 1, filter: '', batch: '', course: '' }
const nav = [
  ['historico', 'Certificados', 'file-badge'],
  ['emitir', 'Nova emissão', 'circle-plus'],
  ['lote', 'Emissão em lote', 'files'],
  ['cursos', 'Cursos', 'book-open'],
  ['instrutores', 'Instrutores', 'users'],
  ['config', 'Configurações', 'settings'],
]
const newBtn = go('Novo certificado', 'plus', 'emitir', 'primary')
const lotBtn = go('Emitir em lote', 'files', 'lote')
function notify(msg) {
  const n = $('#notice')
  clearTimeout(notifyTimer)
  n.textContent = msg
  n.hidden = false
  notifyTimer = setTimeout(() => (n.hidden = true), 3000)
}
function error(e) {
  const dst = dialog.open ? dialog : root,
    box = $('.errors', dst)
  if (!box) return notify(e.message)
  box.textContent = e.message
  box.hidden = false
  box.scrollIntoView({ block: 'nearest' })
}
function guard(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(error)
}
async function api(path, data) {
  const raw = data instanceof File
  const r = await fetch(
    '/api/' + path,
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'X-EPREST': '1', 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
          body: raw ? data : JSON.stringify(data),
        },
  )
  let value
  try {
    value = await r.json()
  } catch {
    throw Error('Sem resposta do servidor. Confira se o sistema está aberto.')
  }
  if (!r.ok) {
    if (r.status === 401 && path !== 'login') location.reload()
    throw Error(value.error)
  }
  return value
}
function openModal(title, html, wide = false) {
  dialog.className = wide ? 'wide' : ''
  dialog.innerHTML = `<header class="spread"><h2>${esc(title)}</h2>${actionIcon('Fechar', 'x', 'close')}</header><div class="body">${errors}${html}</div>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function secretField(label, name, newPassword = false) {
  const id = 'pw-' + name
  return `<div class="field"><label for="${id}">${label}</label><div class="password">${input(name, '', `id="${id}" type="password" autocomplete="${newPassword ? 'new-password' : 'current-password'}" required maxlength="256" ${newPassword ? 'minlength="12"' : ''}`)}${actionIcon('Mostrar senha', 'eye', 'reveal', 'aria-pressed="false"')}</div></div>`
}
function guilloche() {
  const line =
    'M0 -110 C56 -142 220 -151 181 -64 C153 6 65 104 0 110 C-56 142 -220 151 -181 64 C-153 -6 -65 -104 0 -110Z'
  return `<svg aria-hidden="true" class="seal" viewBox="-250 -250 500 500" fill="none">
   <g stroke="#88bfff" stroke-width=".65" opacity=".7">${Array.from({ length: 48 }, (_, n) => `<path transform="rotate(${n * 3.75})" d="${line}"/>`).join('')}</g>
   <g stroke="#d7edff"><circle r="108"/><circle r="100" stroke-dasharray="1.6 3.2" stroke-width="5"/><circle r="89" stroke-width=".7"/></g>
   <path d="M0 -62 L50 -43 V-4 Q50 36 0 64 Q-50 36 -50 -4 V-43Z" stroke="#f5c250" stroke-width="3"/>
   <g fill="#ffc641"><path d="M-33 4Q-30 -25 0 -25T33 4Z"/><rect x="-36" y="9" width="72" height="9" rx="3"/>
   <path d="M-8 -4 V-30 H8 V-4" stroke="#0c335d" stroke-width="4"/></g></svg>`
}
function auth() {
  root.innerHTML = `<main class="auth">
  <aside class="cover"><div class="coverLogo">${logo()}</div>${guilloche()}<div class="coverFoot">Gestão de certificados<span>v0.2.1</span></div></aside>
  <section><div class="authform">${logo()}<div class="eyebrow">EPREST &nbsp; / &nbsp; Certificados</div>
  <h1>Acesso da equipe</h1>
  <form id="login" method="post">
    ${field('E-mail', input('email', '', 'type="email" autocomplete="username" maxlength="254" required autocapitalize="none" placeholder="seu@email.com"'))}
    ${secretField('Senha', 'password')}${errors}
    ${submit('Entrar', 'arrow-right')}
  </form>
  <p class="help">${icon('lock-keyhole')}<span>Precisa de acesso? Fale com o responsável pelo painel na EPREST.</span></p></div>${themeButton()}</section>
 </main>`
}
function head(title, sub, actions = '') {
  return `<div class="spread pageHead"><div><h1>${esc(title)}</h1><p>${sub}</p></div><div class="row">${actions}</div></div>${errors}`
}
function shell() {
  const active = route === 'curso' ? 'cursos' : route
  root.innerHTML = `<div class="shell"><aside class="side"><div class="brand">${logo()}</div><div class="product">CERTIFICADOS</div>
    <nav>${nav.map(([r, t, i], j) => (j === 3 ? '<div class="label">CADASTROS</div>' : j === 5 ? '<hr>' : '') + `<a href="#${r}" class="${r === active ? 'active' : ''}"${r === active ? ' aria-current="page"' : ''}>${icon(i)}${t}</a>`).join('')}</nav>
    <div class="sideFoot"><div class="profile"><div class="avatar">${esc(state.user.name[0].toUpperCase())}</div><div><b title="${esc(state.user.name)}">${esc(state.user.name)}</b><small>${state.user.role}</small></div>${actionIcon('Sair', 'log-out', 'logout')}</div></div>
    </aside><button class="shade" data-action="menu" aria-label="Fechar menu"></button>
    <div class="workspace"><div class="bar">${actionIcon('Menu', 'menu', 'menu')}<span>EPREST</span><span class="slash">/</span><strong>${esc(nav.find((n) => n[0] === active)?.[1] || 'Certificados')}</strong><small>v0.2.1</small>${themeButton()}</div><main class="content"></main></div></div>`
}
function setView(html) {
  $('.content').innerHTML = html
  refreshSample()
}
function options(items, value = '', empty = 'Selecione') {
  return (
    '<option value="">' +
    empty +
    '</option>' +
    items.map(([k, v]) => `<option value="${esc(k)}"${select(k, value)}>${esc(v)}</option>`).join('')
  )
}
function courseOptions(onlyReady = false) {
  return state.courses.filter((c) => !onlyReady || c.team.length).map((c) => [c.id, c.code + ' · ' + c.name])
}
function onboarding() {
  const people = state.people.length
  return `<div class="intro"><div class="introtext"><div class="eyebrow">PRIMEIROS PASSOS</div><h2>${people ? 'Configure o primeiro curso' : 'Prepare a primeira emissão'}</h2><p>${people ? 'Vincule os profissionais ao curso e escolha quais credenciais irão para o certificado.' : 'Cadastre um instrutor e selecione as credenciais no curso. O modelo da NR-35 já está disponível para revisão.'}</p>
    <div class="row">${people ? go('Configurar curso', 'book-open', 'cursos', 'primary') : go('Cadastrar instrutor', 'user-round-plus', 'instrutores/novo', 'primary')}${button('Ver modelo', 'eye', 'sample', '', codeAttr(state.courses[0].id))}</div></div><div class="intro-sample"></div></div>`
}
function historyPage() {
  setView(
    head('Certificados', 'Busque um certificado ou filtre pela situação.', lotBtn + newBtn) +
      `<div class="stats"></div>${state.courses.some((c) => c.team.length) ? '' : onboarding()}
     <section class="card tableCard"><div class="tableTools"><div class="search">${icon('search')}${input('query', filters.q, 'type="search" placeholder="Aluno, CPF, empresa ou AUT ID" aria-label="Buscar por aluno, CPF, empresa ou AUT ID"')}</div>
     <select name="filterCourse" aria-label="Filtrar curso">${options(courseOptions(), filters.course, 'Todos os cursos')}</select>
     ${filters.batch ? button('Limpar lote', 'x', 'reset') : ''}</div><div id="list"></div></section>`,
  )
  return list()
}
async function list() {
  const stamp = ++lastHistory,
    h = await api('history', filters)
  if (stamp !== lastHistory || route !== 'historico') return
  filters.page = h.page
  const labels = ['Todos', 'Válidos', 'A vencer', 'Vencidos', 'Suspensos']
  $('.stats').innerHTML = statuses
    .map(
      (s, i) =>
        `<button type="button" aria-pressed="${(filters.filter || 'Todos') === s}" class="stat ${tones[i]} ${(filters.filter || 'Todos') === s ? 'selected' : ''}" data-action="filter" data-id="${i ? s : ''}" ${i === 2 ? 'title="Até 30 dias para vencer"' : ''}><span class="statIcon">${icon(['file-check-2', 'badge-check', 'clock-3', 'circle-alert', 'ban'][i])}</span><div><small>${labels[i]}</small><b>${h.counts[s]}</b></div></button>`,
    )
    .join('')
  $('#list').innerHTML =
    (h.total
      ? `<div class="scroll"><table><thead><tr><th>Aluno / CPF</th><th>Curso</th><th>Empresa</th><th>Emissão</th><th>Vencimento</th><th>Situação</th><th></th></tr></thead>
    <tbody>${h.rows.map((r) => `<tr class="clickable" data-action="detail" ${codeAttr(r.code)}><td><button class="nameLink">${esc(r.name)}</button><small>${esc(r.cpf)}</small></td><td><b>${esc(r.courseCode)}</b><small>${esc(r.courseName)}</small></td><td>${esc(r.company) || '—'}</td><td>${br(r.issued)}</td><td>${br(r.expires)}</td><td>${badge(r.status)}</td><td>${icon('chevron-right')}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${icon('file-badge')}<h3>${h.counts.Todos ? 'Nenhum resultado' : 'Nenhum certificado emitido'}</h3><p>${h.counts.Todos ? 'Tente outro termo ou remova os filtros.' : 'As emissões individuais e em lote aparecerão aqui.'}</p>${h.counts.Todos ? button('Limpar filtros', 'x', 'reset') : ''}</div>`) +
    `<div class="pagination"><span>${h.total} registro${h.total === 1 ? '' : 's'}</span><div class="row">${h.total > 15 ? actionIcon('Anterior', 'chevron-left', 'prev', h.page < 2 ? 'disabled' : '') + h.page + ' / ' + Math.ceil(h.total / 15) + actionIcon('Próxima', 'chevron-right', 'next', h.page * 15 >= h.total ? 'disabled' : '') : ''}</div></div>`
}
function certSvg(ops) {
  return `<svg class="paper" role="img" aria-label="Prévia da página" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 841.89 595.28">${ops
    .map(([t, x, y, a, b, c, d, w]) => {
      if (t === 'r') return `<rect x="${x}" y="${y}" width="${a}" height="${b}" fill="${c}"/>`
      if (t === 'p') return `<path d="${x}" fill="${y}"/>`
      if (t === 'logo')
        return `<image href="${Number.isSafeInteger(c) ? '/api/logos/' + c + '.png' : '/eprest.png'}" x="${x}" y="${y}" width="${a}" height="${b}"/>`
      return `<text x="${x}" y="${y}" font-size="${b}" font-family="${c >= 2 ? 'Jost' : 'Montserrat'}" font-weight="${c % 2 ? 700 : 400}" fill="${d}" textLength="${w}" lengthAdjust="spacingAndGlyphs">${esc(a)}</text>`
    })
    .join('')}</svg>`
}
function viewer(pages, zoom = false) {
  return `<div class="viewer"><div class="spread"><div class="tabs"><button type="button" data-action="front" class="on">Frente</button><button type="button" data-action="back">Verso</button></div>${zoom ? actionIcon('Ampliar', 'maximize-2', 'zoom') : '<small>A4 horizontal</small>'}</div>${pages.map((p, i) => `<div class="sheet"${i ? ' hidden' : ''}>${certSvg(p)}</div>`).join('')}</div>`
}
async function detail(code) {
  const r = (record = await api('cert/' + code))
  const actions =
    (r.suspended ? '' : link('Baixar PDF', 'download', '/api/cert/' + code + '.pdf', 'primary')) +
    button('Copiar AUT ID', 'copy', 'copy-id', '', codeAttr(code)) +
    (state.user.role === 'Owner'
      ? button(
          r.suspended ? 'Reativar' : 'Suspender',
          r.suspended ? 'rotate-ccw' : 'ban',
          'status',
          r.suspended ? '' : 'danger',
        )
      : '')
  openModal(
    'Detalhes do certificado',
    `<div class="spread"><h3>${esc(r.name)}</h3>${badge(r.status)}</div><p>${esc(r.courseCode)} · ${esc(r.courseName)}</p>
    <div class="row actions">${actions}</div>
    ${r.suspended ? note('O certificado está suspenso. A segunda via está bloqueada.', 'warning') : ''}
    <div class="details"><div>${viewer(r.pages)}</div><div><dl>
    ${describe('AUT ID', code)}${describe('CPF', r.cpf)}${describe('Empresa · interna', r.company || '—')}${describe('Conclusão', br(r.conclusion))}${describe('Emissão', br(r.issued))}${describe('Vencimento', br(r.expires))}${describe('Modelo do curso', 'Versão ' + r.model.version)}</dl></div></div>
    ${r.batch ? `<div class="row actions">${button('Ver turma', 'users', 'batch-history', '', codeAttr(r.batch))}${link('ZIP sem suspensos', 'archive', '/api/lote/' + r.batch + '.zip')}</div>` : ''}
    <h3 class="sectionTitle">Histórico de ações</h3><div class="timeline">${r.events.map((e) => `<div><b>${esc(e.action)}</b> · ${esc(e.actor)}<small>${new Date(e.created).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</small>${e.reason ? '<p>' + esc(e.reason) + '</p>' : ''}</div>`).join('')}</div>`,
    true,
  )
}

function peoplePage() {
  setView(
    head(
      'Instrutores',
      'Cadastre profissionais, suas qualificações e registros.',
      button('Novo instrutor', 'plus', 'person', 'primary'),
    ) +
      (state.people.length
        ? `<div class="cards">${state.people.map((p) => `<div class="card person"><div class="spread"><div class="avatar">${esc(p.name[0])}</div>${actionIcon('Editar', 'pencil', 'person', codeAttr(p.id))}</div><h2>${esc(p.name)}</h2><p>${esc(p.qualification)}</p><div class="row records">${p.credentials.map((c) => pill(c.label, 'blue')).join('')}</div></div>`).join('')}</div>`
        : `<div class="card empty">${icon('users')}<h2>Comece pelo primeiro profissional</h2><p>O mesmo profissional pode atuar como instrutor e responsável técnico.</p>${button('Cadastrar instrutor', 'user-round-plus', 'person', 'primary')}</div>`),
  )
}
function credential(c = {}) {
  return `<div class="cred">${input('cred', c.label, 'maxlength="85" required aria-label="Conselho e registro" placeholder="Ex. CREA-SP 000000" ' + codeAttr(c.id || ''))}${actionIcon('Remover credencial', 'trash-2', 'del-cred')}</div>`
}
function editPerson(id) {
  const p = state.people.find((p) => p.id === id)
  openModal(
    p ? 'Editar profissional' : 'Novo instrutor',
    `<form id="person" ${codeAttr(id || '')}>
    ${field('Nome completo', input('name', p?.name, 'required maxlength="120"'))}
    ${field('Qualificação', input('qualification', p?.qualification, 'required maxlength="95" placeholder="Ex. Engenheiro de Segurança do Trabalho"'))}
    <section><h3>Credenciais e conselhos</h3><p>Registre um por campo. A escolha do que imprimir é feita em cada curso.</p>
    <div id="credentials">${(p?.credentials || [{}]).map(credential).join('')}</div>
    ${button('Adicionar credencial', 'plus', 'add-cred', 'plain')}</section>
    <div class="row end">${button('Cancelar', 'x', 'close')}${submit('Salvar instrutor', 'save')}</div></form>`,
  )
}
function coursesPage() {
  setView(
    head(
      'Cursos',
      'Configure o certificado de cada curso antes da emissão.',
      go('Novo curso', 'plus', 'curso', 'primary'),
    ) +
      `<div class="cards courses">${state.courses
        .map(
          (
            c,
          ) => `<article class="card"><div class="spread">${pill(c.code, 'blue')}${c.team.length ? pill('Pronto para emitir', 'green') : pill('Rascunho', 'yellow')}</div>
    <h2>${esc(c.name)}</h2><div class="row muted">${icon('clock-3')}${duration(c.minutes)} <span>·</span>${validity(c.months)} <span>·</span> v${c.version}</div>
    <p>${esc(c.team.map((t) => state.people.find((p) => p.id === t.id)?.name).join(' · ')) || 'Configure a equipe e revise o conteúdo para habilitar a emissão.'}</p>
    <div class="row actions">${go('Configurar', 'pencil', 'curso/' + c.id)}${button('Ver modelo', 'eye', 'sample', 'plain', codeAttr(c.id))}</div></article>`,
        )
        .join('')}</div>`,
  )
}
const roles = ['Instrutor', 'Responsável técnico', 'Instrutor e responsável técnico']
function renderTeam() {
  $('#team').innerHTML = team
    .map((t, i) => {
      const p = state.people.find((p) => p.id === t.id)
      return `<div class="member" data-index="${i}"><div class="grid">
      ${field(
        'Profissional',
        `<select required data-change="professional">${options(
          state.people.map((p) => [p.id, p.name]),
          t.id,
        )}</select>`,
      )}
      ${field('Função', `<select required data-change="role">${roles.map((r) => '<option' + select(r, t.role) + '>' + r + '</option>').join('')}</select>`)}
    </div>${
      p
        ? `<b>Credenciais no certificado</b><label class="check"><input type="checkbox" data-change="all"${checked(t.all)}>Exibir todas, inclusive novas credenciais</label>
      <div class="records">${p.credentials.map((c) => `<label class="check"><input type="checkbox" data-change="credential" value="${c.id}"${t.all ? ' checked disabled' : checked(t.credentials.includes(c.id))}>${esc(c.label)}</label>`).join('')}</div>`
        : ''
    }
    ${button('Remover profissional', 'trash-2', 'del-member', 'plain minor', codeAttr(i))}</div>`
    })
    .join('')
  $('#add-member').hidden = team.length >= Math.min(state.people.length, 3)
}
function editCourse(id) {
  const c = state.courses.find((c) => c.id === id) || {
    ...state.defaults,
    team: [],
    topics: [],
    months: null,
    minutes: 0,
  }
  team = structuredClone(c.team)
  const f = (label, name, more, req = true) =>
    field(label, input(name, c[name], (req ? 'required ' : '') + more))
  setView(
    head(
      c.id ? 'Configurar certificado' : 'Novo curso',
      'As alterações valem apenas para as próximas emissões.',
      go('Voltar', 'arrow-left', 'cursos'),
    ) +
      `<form id="course" ${codeAttr(c.id || '')}><div class="editor"><div class="stack">
    <section class="card stack"><h2>Dados do curso</h2>
      <div class="grid codeGrid">${f('Código', 'code', 'maxlength="24" placeholder="NR-35"')}${f('Nome no certificado', 'name', 'maxlength="170"')}</div>
      <div class="grid">${f('Norma', 'standard', 'maxlength="50" placeholder="NR-35"', false)}${f('Item da norma', 'item', 'maxlength="60" placeholder="35.4.2.1"', false)}</div>
      <div class="grid"><div><b>Duração</b><div class="grid compact">${field('Horas', input('hours', c.id ? Math.floor(c.minutes / 60) : '', 'type="number" min="0" max="10000" required'))}${field('Minutos', input('minutes', c.minutes % 60, 'type="number" min="0" max="59" required'))}</div></div>
      <div><b>Validade</b><div class="compact">${field('Meses após a conclusão', input('months', c.months || '', 'type="number" min="1" max="1200" required ' + (c.months === 0 ? 'disabled' : '')))}</div>
      <label class="check"><input type="checkbox" name="unlimited"${checked(c.months === 0)}> Sem vencimento</label></div></div>
    </section>
    <section class="card stack"><h2>Equipe e registros</h2>
    ${state.people.length ? '<p>Até três profissionais e um espaço para assinatura do aluno.</p>' : note('Cadastre um instrutor para salvar o curso.', 'warning')}
    <div id="team"></div>
    <div class="row"><div id="add-member">${button('Vincular profissional', 'user-round-plus', 'add-member')}</div>${button('Cadastrar instrutor', 'plus', 'person', 'plain')}</div></section>
    <section class="card stack"><h2>Conteúdo do verso</h2>
    ${field('Conteúdo programático', `<textarea name="topics" rows="10" required>${esc(c.topics.join('\n'))}</textarea>`, 'Escreva um tópico por linha. O painel numera os itens.')}
    ${f('Local do treinamento', 'location', 'maxlength="185"')}${f('Instituição', 'issuer', 'maxlength="180"')}${f('CNPJ e contato', 'contact', 'maxlength="160"', false)}</section></div>
    <div class="stack sticky"><section class="card stack"><h2>Modelo A4</h2><p>Confira a frente e o verso com um aluno fictício. Sem equipe, a prévia usa uma instrutora de exemplo.</p><div id="live"></div>
    ${button('Atualizar prévia', 'eye', 'model-preview')}${submit('Salvar curso', 'save')}</section>
    ${!c.team.length && c.id ? note('Revise a norma, o prazo, os tópicos e os dados da escola antes da primeira emissão.', 'warning') : ''}</div>
    </div></form>`,
  )
  renderTeam()
  return modelPreview()
}
const formData = (f) => Object.fromEntries(new FormData(f))
function modelPayload() {
  const f = $('#course'),
    d = formData(f),
    c = state.courses.find((c) => c.id === f.dataset.id)
  return {
    ...d,
    id: c?.id,
    version: c?.version,
    team,
    topics: d.topics
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean),
    minutes: Number(d.hours) * 60 + Number(d.minutes),
    months: d.unlimited ? 0 : Number(d.months),
  }
}
async function showPreview(data) {
  const seq = ++previewSeq
  const el = $('#live')
  if (!el) return
  try {
    const pages = await api('preview', data)
    if (seq !== previewSeq) return
    lastPage = pages
    const back = $('[data-action="back"].on', el)
    el.innerHTML = viewer(pages, true)
    if (back) flip($('.viewer', el), 1)
  } catch (e) {
    if (seq === previewSeq) el.innerHTML = note(esc(e.message), 'warning')
  }
}
function modelPreview() {
  if (!$('#course')) return
  const model = modelPayload()
  if (model.team.some((p) => !p.all && !p.credentials.length)) {
    previewSeq++
    $('#live').innerHTML = note('Selecione ao menos uma credencial de cada profissional.')
    return
  }
  if (!model.name || !model.code || !model.topics.length) {
    previewSeq++
    $('#live').innerHTML = '<p class="muted">Preencha o código, o nome e os tópicos para visualizar.</p>'
    return
  }
  return showPreview({ model })
}
function flip(view, index) {
  $$('.sheet', view).forEach((s, i) => (s.hidden = i !== index))
  $$('.tabs button', view).forEach((b, i) => b.classList.toggle('on', i === index))
}
function issuing() {
  const choices = courseOptions(true)
  setView(
    head('Novo certificado', 'Selecione o curso e preencha os dados da emissão.', lotBtn) +
      (!choices.length
        ? onboarding()
        : `<div class="columns"><section class="card stack"><h2>Dados da emissão</h2>
   <form id="issue">
     ${field('Curso', `<select name="course" required>${options(choices, choices[0][0])}</select>`)}
     <div class="muted" id="course-info"></div>
     ${field('Nome completo', input('name', '', 'required maxlength="120" placeholder="Como deve aparecer no certificado" autocomplete="off"'))}
     ${field('CPF', input('cpf', '', 'required inputmode="numeric" maxlength="14" placeholder="000.000.000-00" autocomplete="off"'))}
     <div class="grid">${field('Conclusão', input('conclusion', state.today, 'type="date" required max="' + state.today + '"'))}${field('Emissão', input('issued', state.today, 'type="date" required max="' + state.today + '"'))}</div>
     ${field('Empresa <span class="muted">· opcional</span>', input('company', '', 'maxlength="160" placeholder="Empresa do aluno"'), 'A empresa aparece apenas no painel.')}
     ${submit('Revisar emissão', 'eye')}
   </form></section><div class="stack sticky"><section class="card stack"><h2>Prévia do certificado</h2><div id="live"></div>
   <p>Nome e CPF de exemplo até o preenchimento. O AUT ID definitivo é gerado ao confirmar.</p></section></div></div>`),
  )
  if (choices.length) return studentPreview()
}
function studentPreview() {
  const f = $('#issue')
  if (!f) return
  const d = formData(f),
    m = state.courses.find((c) => c.id === d.course)
  $('#course-info').textContent = m
    ? duration(m.minutes) + ' de duração · ' + validity(m.months) + (m.months ? ' de validade' : '')
    : ''
  delete d.company
  if (!m) {
    previewSeq++
    $('#live').innerHTML = 'Selecione um curso.'
    return
  }
  return showPreview({ ...d, cpf: d.cpf.replace(/\D/g, '') })
}
function bulk() {
  setView(
    head(
      'Emissão em lote',
      'Importe até 100 alunos por vez. Cada certificado terá PDF e AUT ID próprios.',
      newBtn,
    ) +
      `<div class="columns"><section class="card stack"><h2>1. Preencha o modelo</h2>
   <div class="row">${link('Excel (.xlsx)', 'file-spreadsheet', '/api/modelo.xlsx')}${link('CSV', 'file-text', '/api/modelo.csv')}</div>
   <p>Informe nome, CPF, código ou nome do curso, conclusão e emissão. A empresa é opcional e fica apenas no painel.</p>
   <p>Para usar a mesma data nos dois campos, substitua as colunas Conclusão e Emissão por <b>Data</b>. Use DD/MM/AAAA ou AAAA-MM-DD.</p>
   <div class="row">${
     state.courses
       .filter((c) => c.team.length)
       .map((c) => pill(c.code, 'blue'))
       .join('') || go('Configurar curso', 'book-open', 'cursos')
   }</div></section>
   <section class="card stack"><h2>2. Selecione o arquivo</h2><form id="upload"><label class="drop">${icon('upload')}<b>CSV ou Excel (.xlsx)</b><small>Até 2 MB · Uma aba com valores simples</small><input type="file" name="file" required accept=".csv,.xlsx"></label>${submit('Validar e revisar', 'file-check-2')}</form></section></div><div id="batch"></div>`,
  )
}
function bulkReview(r) {
  const n = r.results.length,
    fail = r.results.filter((x) => x.error).length
  $('#batch').innerHTML =
    `<section class="card stack"><div class="spread"><h2>3. Conferência do lote</h2>${pill(n - fail + ' de ' + n + ' prontos', fail ? 'yellow' : 'green')}</div>
    ${fail ? note('Nenhum certificado emitido. Corrija as linhas indicadas e envie o arquivo de novo.', 'warning') : note('Confira os dados antes de confirmar. O sistema gravará o lote inteiro em uma única operação.')}
    <div class="scroll"><table><thead><tr><th>Linha</th><th>Aluno</th><th>Curso</th><th>Conclusão</th><th>Emissão</th><th>Empresa</th><th>Conferência</th></tr></thead>
    <tbody>${r.results.map((x) => `<tr><td>${x.row}</td><td>${esc(x.name)}<small>${esc(x.cpf)}</small></td><td>${esc(x.course)}</td><td>${x.conclusion ? br(x.conclusion) : '—'}</td><td>${x.issued ? br(x.issued) : '—'}</td><td>${esc(x.company) || '—'}</td><td>${x.error ? '<span class="bad">' + esc(x.error) + '</span>' : pill('Pronto', 'green')}</td></tr>`).join('')}</tbody></table></div>
    ${!fail ? button('Confirmar emissão de ' + n + (n === 1 ? ' certificado' : ' certificados'), 'badge-check', 'confirm', 'primary') : ''}</section>`
  $('#batch').scrollIntoView({ block: 'start' })
}
function settings() {
  const me = state.user
  setView(
    head(
      'Configurações',
      me.role === 'Owner'
        ? 'Gerencie a marca, a senha e os acessos da equipe.'
        : 'Gerencie a senha e os acessos da equipe.',
    ) +
      `<div class="columns"><div class="stack">
  <section class="card stack"><h2>Minha conta</h2>
  <div class="personRow"><span class="avatar">${esc(me.name[0].toUpperCase())}</span><div><b>${esc(me.name)}</b><small>${esc(me.email)}</small></div>${pill(me.role, 'blue')}</div>
  ${button('Alterar senha', 'lock-keyhole', 'change-pw')}</section>
  <section class="card stack"><h2>Destino dos QR Codes</h2>
  <p>Os novos certificados apontam para o portal da EPREST. Cada endereço termina com o AUT ID.</p>
  <div class="address">${esc(state.base)}/<strong>AUT-ID</strong></div>
  <small>A equipe do portal precisa ativar a página antes da primeira consulta externa.</small></section></div>
  <div class="stack">${me.role === 'Owner' ? brandingCard() : ''}
  <section class="card stack"><h2>Acessos da equipe</h2><p>Administradores cadastram cursos, emitem e baixam certificados. O Owner também gerencia os acessos e pode suspender ou reativar certificados.</p>
  ${me.role === 'Owner' ? '<div>' + state.users.map((u) => `<div class="spread user"><div><b>${esc(u.name)}</b><small>${esc(u.email)}</small><small>${u.role} · ${u.active ? 'Ativo' : 'Inativo'}</small></div>${u.role === 'Admin' ? button(u.active ? 'Desativar' : 'Ativar', u.active ? 'ban' : 'check', 'user-toggle', 'plain', codeAttr(u.id)) : ''}</div>`).join('') + '</div>' + button('Adicionar administrador', 'user-round-plus', 'user-add', 'primary') : '<small>Para incluir ou desativar uma conta, fale com o Owner.</small>'}</section></div></div>`,
  )
  wireLogoForm()
}
async function render() {
  const [page, id] = location.hash.slice(1).split('/')
  route = page || 'historico'
  dialog.close()
  clearTimeout(liveTimer)
  previewSeq++
  state = await api('state')
  applyLogo(state.logoId)
  if (!$('#root')) return
  shell()
  window.scrollTo(0, 0)
  if (route === 'instrutores') {
    peoplePage()
    if (id === 'novo') {
      history.replaceState(null, '', '#instrutores')
      editPerson()
    }
    return
  }
  if (route === 'cursos') return coursesPage()
  if (route === 'curso') return editCourse(id)
  if (route === 'emitir') return issuing()
  if (route === 'lote') return bulk()
  if (route === 'config') return settings()
  route = 'historico'
  return historyPage()
}
function showIndividual(r) {
  const x = r.results[0]
  if (x.error) throw Error(x.error)
  openModal(
    'Conferir antes de emitir',
    `
    <div class="details"><div>${viewer(r.pages)}</div><div><dl>
      ${describe('Aluno', x.name)}${describe('CPF', x.cpf)}${describe('Curso', x.course)}${describe('Conclusão', br(x.conclusion))}${describe('Emissão', br(x.issued))}${describe('Vencimento', br(x.expires))}${describe('Empresa · interna', x.company || '—')}</dl></div></div>
    <div class="row end actions">${button('Voltar', 'arrow-left', 'close')}${button('Confirmar emissão', 'badge-check', 'confirm', 'primary')}</div>`,
    true,
  )
}
async function confirmIssue(btn) {
  if (!review?.id) throw Error('Revise a emissão novamente.')
  btn.disabled = true
  btn.textContent = 'Gerando PDF…'
  const id = review.id
  review = null
  let result
  try {
    result = await api('issue', { id })
  } catch (e) {
    btn.textContent = 'Revise os dados novamente'
    throw e
  }
  filters = { q: '', filter: '', course: '', page: 1, batch: result.batch || '' }
  if (!result.batch) {
    $('#issue').reset()
    await studentPreview()
    notify('Certificado emitido.')
    await detail(result.codes[0])
  } else {
    bulk()
    openModal(
      'Lote emitido',
      `<p>${result.codes.length} certificado(s) no histórico. O ZIP contém um PDF de duas páginas por aluno.</p><div class="row actions">${link('Baixar ZIP', 'archive', '/api/lote/' + result.batch + '.zip', 'primary')}${button('Ver turma', 'users', 'batch-history', '', codeAttr(result.batch))}</div>`,
    )
    filters.batch = ''
  }
}
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.target,
    btn = $('[type="submit"]', f)
  if (btn?.disabled) return
  if (btn) btn.disabled = true
  guard(async () => {
    const data = formData(f),
      id = f.dataset.id
    const message = $('.errors', dialog.open ? dialog : root)
    if (message) message.hidden = true
    try {
      if (f.id === 'resetBrand') {
        await saveBrand('logo/reset', {})
        dialog.close()
        return
      }
      if (f.id === 'password') {
        if (data.password !== data.confirm) throw Error('As novas senhas não coincidem.')
        await api('password', { password: data.password, currentPassword: data.currentPassword })
        location.replace('/')
        return
      }
      if (f.id === 'login') {
        await api(f.id, data)
        location.reload()
        return
      }
      if (f.id === 'person') {
        const p = state.people.find((p) => p.id === id)
        const credentials = $$('[name="cred"]', f).map((i) => ({ id: i.dataset.id, label: i.value }))
        const out = await api('people', { ...data, id, version: p?.version, credentials })
        state = await api('state')
        applyLogo(state.logoId)
        dialog.close()
        notify('Instrutor salvo.')
        if (route === 'curso') {
          if (!p && team.length < 3) team.push({ id: out.id, role: roles[0], all: true, credentials: [] })
          renderTeam()
          await modelPreview()
        } else peoplePage()
      }
      if (f.id === 'course') {
        await api('courses', modelPayload())
        notify('Curso salvo.')
        location.hash = 'cursos'
      }
      if (f.id === 'issue') {
        data.cpf = data.cpf.replace(/\D/g, '')
        review = await api('review', data)
        showIndividual(review)
      }
      if (f.id === 'upload') {
        $('#batch').innerHTML = ''
        const ext = data.file.name.split('.').pop().toLowerCase()
        if (!['xlsx', 'csv'].includes(ext)) throw Error('Escolha um CSV ou XLSX.')
        if (data.file.size > 2097152) throw Error('O limite por arquivo é de 2 MB.')
        review = await api('review.' + ext, data.file)
        bulkReview(review)
      }
      if (f.id === 'status') {
        await api('cert/' + record.code, { suspend: !record.suspended, reason: data.reason })
        notify('Situação atualizada.')
        await detail(record.code)
        if (route === 'historico') await list()
      }
      if (f.id === 'addUser') {
        await api('users', data)
        await render()
        notify('Administrador cadastrado.')
      }
    } finally {
      if (btn) btn.disabled = false
    }
  })()
})
document.addEventListener(
  'click',
  guard(async (e) => {
    const btn = e.target.closest('[data-action]')
    if (!btn || btn.disabled) {
      if (e.target.closest('nav a')) $('.shell').classList.remove('open')
      return
    }
    const { action: a, id } = btn.dataset
    if (a === 'menu') {
      const open = $('.shell').classList.toggle('open')
      $('.bar [data-action="menu"]').setAttribute('aria-expanded', String(open))
      if (open) $('nav a.active').focus()
    }
    if (a === 'close') dialog.close()
    if (a === 'reset-logo') {
      openModal(
        'Restaurar logotipo original',
        `<form id="resetBrand">
        <div class="brandProof"><img src="/eprest.png" alt="Logotipo original da EPREST"></div>
        <p>A marca original voltará ao login, ao painel e às próximas emissões. Os certificados anteriores serão preservados.</p>
        <div class="row end">${button('Cancelar', 'x', 'close')}${submit('Restaurar logotipo', 'rotate-ccw')}</div>
      </form>`,
      )
    }
    if (a === 'logout') {
      await api('logout', {})
      location.href = '/'
    }
    if (a === 'person') editPerson(id)
    if (a === 'add-cred') {
      $('#credentials').insertAdjacentHTML('beforeend', credential())
      $$('#credentials input').at(-1).focus()
    }
    if (a === 'del-cred') {
      if ($$('.cred').length === 1) throw Error('Mantenha pelo menos uma credencial.')
      btn.closest('.cred').remove()
    }
    if (a === 'add-member') {
      const p = state.people.find((p) => !team.some((t) => t.id === p.id))
      if (!p) return
      team.push({ id: p.id, role: roles[0], all: true, credentials: [] })
      renderTeam()
      await modelPreview()
    }
    if (a === 'del-member') {
      team.splice(Number(id), 1)
      renderTeam()
      await modelPreview()
    }
    if (a === 'model-preview') await modelPreview()
    if (a === 'sample') openModal('Modelo do certificado', viewer(await api('preview', { sample: id })), true)
    if (a === 'front' || a === 'back') flip(btn.closest('.viewer'), a === 'back' ? 1 : 0)
    if (a === 'zoom') {
      const back = $('[data-action="back"].on', btn.closest('.viewer'))
      openModal('Prévia do certificado', viewer(lastPage), true)
      if (back) flip($('.viewer', dialog), 1)
    }
    if (a === 'filter') {
      filters.filter = id
      filters.page = 1
      await list()
    }
    if (a === 'prev' || a === 'next') {
      filters.page += a === 'prev' ? -1 : 1
      await list()
    }
    if (a === 'reset') {
      filters = { q: '', page: 1, filter: '', course: '', batch: '' }
      await historyPage()
    }
    if (a === 'detail') await detail(id)
    if (a === 'confirm') await confirmIssue(btn)
    if (a === 'status') {
      const restoring = record.suspended
      openModal(
        restoring ? 'Reativar certificado' : 'Suspender certificado',
        `<form id="status"><b>${esc(record.name)} · ${record.code}</b>
      <p>${restoring ? 'O vencimento original será mantido. A segunda via ficará disponível de novo.' : 'O painel bloqueará a segunda via imediatamente. Quem já baixou o arquivo continuará com a cópia.'}</p>
      ${field('Motivo interno', '<textarea name="reason" rows="4" maxlength="500" required></textarea>')}
      <div class="row end">${button('Cancelar', 'x', 'close')}${submit(restoring ? 'Reativar' : 'Suspender', restoring ? 'rotate-ccw' : 'ban')}</div></form>`,
      )
    }
    if (a === 'batch-history') {
      filters = { q: '', filter: '', course: '', page: 1, batch: id }
      if (route === 'historico') {
        dialog.close()
        await historyPage()
      } else location.hash = 'historico'
    }
    if (a === 'reveal') {
      const input = $('input', btn.parentElement)
      input.type = input.type === 'password' ? 'text' : 'password'
      const show = input.type === 'text'
      btn.innerHTML = icon(show ? 'eye-off' : 'eye')
      btn.title = show ? 'Ocultar senha' : 'Mostrar senha'
      btn.setAttribute('aria-label', btn.title)
      btn.setAttribute('aria-pressed', String(show))
    }
    if (a === 'copy-id') {
      try {
        await navigator.clipboard.writeText(id)
        btn.textContent = 'AUT ID copiado'
      } catch {
        throw Error('Selecione e copie o AUT ID nos detalhes.')
      }
    }
    if (a === 'change-pw')
      openModal(
        'Alterar senha',
        `<form id="password" method="post">
     ${secretField('Senha atual', 'currentPassword')}${secretField('Nova senha', 'password', true)}
     <small>Use pelo menos 12 caracteres.</small>${secretField('Confirme a nova senha', 'confirm', true)}
     <p>Depois da troca, entre de novo com a nova senha. As outras sessões serão encerradas.</p>
     ${submit('Salvar e sair', 'lock-keyhole')}</form>`,
      )
    if (a === 'user-add')
      openModal(
        'Adicionar administrador',
        `<form id="addUser" method="post">${field('Nome', input('name', '', 'required maxlength="70"'))}
     ${field('E-mail', input('email', '', 'type="email" required autocomplete="off" maxlength="254"'))}
     ${secretField('Senha inicial', 'password', true)}<small>Use pelo menos 12 caracteres. A pessoa pode trocar a senha em Configurações.</small>
     ${submit('Criar conta')}</form>`,
      )
    if (a === 'user-toggle') {
      const u = state.users.find((u) => u.id === id)
      await api('users', { id, active: !u.active })
      await render()
    }
  }),
)
document.addEventListener('input', (e) => {
  const t = e.target
  if (t.name === 'cpf') {
    t.value = t.value
      .replace(/\D/g, '')
      .slice(0, 11)
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
      .replace(/(\.\d{3})(\d{1,2})$/, '$1-$2')
  }
  if (t.name === 'query') {
    filters.q = t.value
    filters.page = 1
    clearTimeout(liveTimer)
    liveTimer = setTimeout(guard(list), 240)
  }
  if ((t.closest('#issue') && t.name !== 'company') || t.closest('#course')) {
    clearTimeout(liveTimer)
    liveTimer = setTimeout(guard(route === 'curso' ? modelPreview : studentPreview), 400)
  }
})
document.addEventListener(
  'change',
  guard(async (e) => {
    const t = e.target
    if (t.name === 'file') {
      $('#batch').innerHTML = ''
      review = null
    }
    if (t.name === 'filterCourse') {
      filters.course = t.value
      filters.page = 1
      await list()
    }
    if (t.name === 'unlimited') $('[name="months"]').disabled = t.checked
    if (t.dataset.change) {
      const m = team[Number(t.closest('.member').dataset.index)]
      switch (t.dataset.change) {
        case 'professional':
          m.id = t.value
          m.credentials = []
          m.all = true
          break
        case 'role':
          m.role = t.value
          break
        case 'all':
          m.all = t.checked
          break
        case 'credential':
          m.credentials = $$('[data-change="credential"]:checked', t.closest('.member')).map((c) => c.value)
          break
      }
      renderTeam()
      clearTimeout(liveTimer)
      await modelPreview()
    }
  }),
)
async function start() {
  const [session, brand] = await Promise.all([api('session'), api('brand')])
  applyLogo(brand.logoId)
  const sync = () => refreshLogo().catch(() => {})
  logoChannel?.addEventListener('message', sync)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync()
  })
  if (!session.user) return auth()
  window.addEventListener('hashchange', guard(render))
  await render()
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !dialog.open && $('.shell.open')) {
    $('.shell').classList.remove('open')
    $('.bar [data-action="menu"]').focus()
  }
})
guard(start)()
dialog.addEventListener('close', () => {
  if (!dialog.open) dialog.replaceChildren()
})
