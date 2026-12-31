import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { requireThat } from './domain.js'

// Account provisioning is an operator command. No HTTP endpoint creates the first Owner.
export async function consoleAccount(db, args) {
  if (args.includes('--migrar')) {
    const i = args.indexOf('--migrar')
    requireThat(args[i + 1] && args[i + 2], 'Informe o usuário antigo e o novo e-mail.')
    db.migrateIdentity(args[i + 1], args[i + 2])
    console.log('E-mail atualizado. Reinicie o painel.')
    return
  }
  requireThat(!db.hasUser(), 'Já existe uma conta. Para atualizar um login da Alpha, use --migrar.')
  requireThat(process.stdin.isTTY, 'Abra o terminal interativo para criar o primeiro Owner.')
  let hidden = false
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!hidden) process.stdout.write(chunk)
      done()
    },
  })
  const terminal = createInterface({ input: process.stdin, output, terminal: true })
  terminal.on('SIGINT', () => {
    terminal.close()
    process.exit(1)
  })
  async function secret(label) {
    process.stdout.write(label)
    hidden = true
    try {
      return await terminal.question('')
    } finally {
      hidden = false
      process.stdout.write('\n')
    }
  }
  try {
    console.log('Primeiro acesso da equipe EPREST')
    const email = process.env.OWNER_EMAIL || (await terminal.question('E-mail do Owner: '))
    console.log('Conta: ' + email)
    const password = await secret('Defina a senha (mínimo de 12 caracteres): ')
    requireThat(password === (await secret('Confirme a senha: ')), 'As senhas são diferentes.')
    db.addUser({ name: 'EPREST', email, password }, true)
    console.log('Owner cadastrado.')
  } finally {
    terminal.close()
  }
}
