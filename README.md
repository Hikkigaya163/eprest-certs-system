# EPREST Certificados v0.2.1

Painel interno de emissão de certificados. A equipe entra com e-mail e senha. O cadastro de usuários fica restrito ao Owner. Não existe formulário de inscrição pública, página de consulta nem API pública de validação neste serviço.

## Primeiro acesso

- No ZIP de execução, abra `INICIAR-WINDOWS.cmd` ou use `node eprest.cjs --abrir`. Se a edição não incluir o diretório `runtime`, instale o Node.js 24.24.0. No primeiro uso, o terminal solicita o e-mail do Owner e a senha duas vezes, sem exibir a senha. O programa escuta em http://127.0.0.1:3510.
- A partir do código-fonte, rode `npm ci --ignore-scripts`, `npm run build`, `npm test` e `node eprest.cjs --abrir`. Para criar somente a primeira conta no terminal, rode `node eprest.cjs --owner`.
- Use uma senha de 12 a 256 caracteres. Em **Configurações**, o Owner pode cadastrar ou desativar administradores. Cada pessoa pode trocar sua senha. A troca encerra todas as sessões da conta. As sessões duram até oito horas e terminam ao reiniciar o serviço. Não há envio de senha por e-mail.
- Para migrar uma instalação da Alpha, faça uma cópia do banco e pare a instância anterior. Mantenha a pasta `dados`. Se a conta tinha um apelido, execute `node eprest.cjs --migrar apelido pessoa@example.com` no terminal local usando os valores corretos. Repita para cada conta antiga. A senha, o ID interno, as emissões e os documentos originais são preservados. O comando não redefine a senha.

## Configurar os certificados

1. Em **Instrutores**, informe nome, qualificação e pelo menos uma credencial. Digite cada conselho, UF e número no mesmo campo, na forma que deve sair no PDF. Use um campo separado para cada registro.
2. Em **Cursos**, abra o rascunho da NR-35 ou crie outro curso. Informe um código exclusivo, nome, norma e item quando aplicáveis. Cursos com o mesmo nome devem ter códigos distintos para importação.
3. Configure a duração em horas e minutos. Configure separadamente o prazo de validade em meses ou escolha **Sem vencimento**. O vencimento usa a data de conclusão. Se o mês final não tiver o dia correspondente, o sistema usa o último dia do mês.
4. Vincule até três profissionais. Se uma pessoa acumular duas funções, selecione a função dupla. Mantenha **Exibir todas** para incluir também as novas credenciais desse profissional nas próximas emissões. Para imprimir um conjunto fixo, desmarque a opção e selecione os registros. Antes de remover uma credencial vinculada individualmente, atualize os cursos que a usam.
5. Informe um tópico por linha, local, instituição e contato. A numeração romana é automática. Confira a prévia frente e verso. Se os dados excederem o espaço, o painel solicita ajustes, preservando o formato A4 horizontal em duas páginas.
6. Revise com os responsáveis da EPREST o texto, a norma, a validade e os dados institucionais da NR-35. O conteúdo inicial é um exemplo extraído da referência enviada. A equipe fictícia da prévia desaparece ao vincular profissionais.

Os campos de assinatura são para preenchimento manual. Para impressão frente e verso em paisagem, teste a virada pela borda curta e a margem física da sua impressora. O QR aponta para o futuro endereço do portal, que ainda precisa implementar a consulta. Esta versão não oferece assinatura digital nem verifica alterações em um PDF apresentado por terceiros.

## Emitir e consultar

- Em **Nova emissão**, selecione o curso, digite nome, CPF, conclusão, emissão e, se desejar, empresa. As datas devem ser válidas. A emissão pode ocorrer entre a conclusão e o dia atual, no horário de São Paulo.
- A empresa é interna. A frente inclui o CPF integral. A lista interna mascara o CPF. Use o botão **Copiar AUT ID** nos detalhes para localizar uma emissão depois.
- Em **Certificados**, procure por nome, CPF, empresa, curso ou AUT ID. Abra a linha para baixar a segunda via original e consultar o histórico. Alterações futuras nos cadastros preservam o PDF já emitido.
- A situação **A vencer** inclui o dia do vencimento e os 30 dias anteriores. Depois disso aparece **Vencido**. A suspensão prevalece sobre as datas. Para suspender ou reativar, abra o registro como Owner e informe o motivo. A reativação preserva os prazos.
- A suspensão fica registrada no histórico e bloqueia a segunda via e a inclusão nos novos ZIPs. Arquivos já distribuídos permanecem com os destinatários.
- Uma combinação de CPF, curso e conclusão admite apenas uma emissão, mesmo se suspensa. A versão 0.2.1 não substitui um registro com erro por outra emissão com essa mesma combinação. Revise antes de confirmar.

## Importar uma turma

Baixe o modelo em **Emissão em lote**. Cada lote recebe no máximo 100 alunos e 2 MB. No Excel, use .xlsx com uma única aba preenchida e valores simples. No CSV, use ponto e vírgula, vírgula ou tabulação e prefira UTF-8. Não adicione colunas de duração, prazo ou instrutor.

| Coluna | Preenchimento |
| --- | --- |
| Nome | Nome e sobrenome do aluno |
| CPF | 11 dígitos, com ou sem máscara. No Excel, mantenha como texto para preservar zeros iniciais |
| Curso | Código cadastrado, por exemplo NR-35, ou nome sem ambiguidade |
| Conclusão | DD/MM/AAAA, AAAA-MM-DD ou célula de data do Excel |
| Emissão | Mesmo formato da conclusão |
| Empresa | Opcional, apenas para o controle da equipe |

Para usar o mesmo dia nos dois campos, substitua **Conclusão** e **Emissão** por uma única coluna **Data**. Uma planilha pode misturar cursos. A conferência expira em 15 minutos. Uma nova conferência na mesma sessão substitui a anterior. Se houver erro, corrija o arquivo e valide novamente. O lote só é gravado por inteiro. O ZIP contém PDFs individuais identificados pelo AUT ID. Para recuperar o ZIP depois, abra um dos certificados da turma.

## Preservar os registros

O SQLite e os PDFs originais ficam em `dados/eprest.sqlite`. Enquanto o serviço estiver aberto, a pasta pode conter arquivos auxiliares. O banco contém dados pessoais, inclusive CPF completo, e não possui criptografia própria. Restrinja o acesso à pasta e às cópias. Use dados fictícios durante a avaliação.

- Execute **BACKUP-WINDOWS.cmd** ou `node tools/backup.js`. A cópia consistente fica em `backups`. O utilitário confere a integridade do SQLite e informa a quantidade de certificados. Guarde cópias protegidas em outro local.
- Para testar a restauração, use uma pasta nova com a mesma versão do aplicativo. Crie a subpasta `dados` vazia e copie o arquivo de backup .sqlite como `dados/eprest.sqlite`. Encerre o painel anterior antes de abrir o restaurado. Confira as contas, o total e algumas segundas vias antes de adotar a cópia. Não misture arquivos auxiliares de bancos diferentes.
- Para atualizar, faça backup, encerre o aplicativo e mantenha a pasta original separada. Nunca substitua um banco ativo com uma cópia vazia. O aplicativo não depende de dados do navegador para guardar as emissões.

## Portal EPREST

Novos QR Codes usam `URL_CONSULTA` seguida de uma barra e do AUT ID. O padrão é `https://eprest.grupoamgbrasil.com/validar`. Defina o caminho definitivo **antes** de distribuir novos certificados. A página externa e a integração entre servidores são uma etapa posterior. Os PDFs da Alpha mantêm o endereço original. Os arquivos já baixados não mudam quando um registro é suspenso.

## Atualização para a v0.2.1

Preserve o arquivo `.env`, o nome do projeto Compose e os volumes de registros e de cópias. A atualização da v0.2 não muda a estrutura do banco. Caso venha da v0.1, o aplicativo cria a tabela de logotipos automaticamente. A reinicialização encerra sessões e revisões pendentes.

Gere um backup verificado antes de substituir o serviço. Na raiz da v0.2.1 empacotada, execute `node tools/check-upgrade.mjs --trial CAMINHO_DO_BACKUP` em ambiente isolado. O teste usa uma cópia temporária. Depois da troca, execute `node tools/check-upgrade.mjs --check CAMINHO_DO_BACKUP` no novo serviço. O utilitário compara os registros, inclusive PDFs, eventos e logotipos, sem exibir o conteúdo. Se houve atividade entre o backup e a conferência, investigue as diferenças antes de restaurar uma cópia.

No Docker, prepare a imagem primeiro e use `up -d --no-deps --no-build eprest-certs` no mesmo projeto, com os mesmos arquivos Compose. Se precisar voltar à v0.2, selecione o commit e a imagem anteriores e recrie somente esse serviço. Mantenha os volumes e os registros posteriores ao backup. Para conferir as prévias de certificados clássicos com marca personalizada, use a v0.2.1 ou posterior.

## Publicação isolada na VPS

O projeto Compose se chama `eprest-certs`. O serviço roda sem privilégios e mantém registros e backups em dois volumes próprios. A configuração base não expõe porta no host. Use os arquivos Docker do repositório. A pasta gerada para execução local não substitui os fontes.

1. Verifique os serviços e as redes com `docker compose ls`, `docker ps` e `docker network ls`. Confira o destino DNS e o proxy do subdomínio. Se já existir um projeto, host ou volume com o mesmo nome, confirme a propriedade e faça backup antes de qualquer alteração.
2. Copie `.env.example` para `.env`. Confira as URLs. Para Caddy em contêiner, defina `REDE_CADDY` com a rede do proxy, verificada na VPS. Use o procedimento abaixo. Para Caddy no host, substitua `compose.caddy.yaml` por `compose.host.yaml`, confirme que a porta 3510 está livre e use `127.0.0.1:3510` no proxy.
3. Execute na pasta deste projeto, com um terminal interativo. O comando de criação da conta serve apenas para uma instalação nova. A senha deve ser digitada no terminal privado.

```sh
docker compose -f compose.yaml -f compose.caddy.yaml config --quiet
docker compose -f compose.yaml -f compose.caddy.yaml build eprest-certs
docker compose -f compose.yaml -f compose.caddy.yaml run --rm --no-deps eprest-certs node eprest.cjs --owner
docker compose -f compose.yaml -f compose.caddy.yaml up -d --no-deps --wait eprest-certs
```

4. Acrescente apenas o bloco de `deploy/certs.caddy` à configuração já existente do Caddy. Preserve os outros hosts. Faça uma cópia da configuração ativa, valide a nova com `caddy validate` e aplique por `caddy reload` no ambiente do proxy. Mantenha o cabeçalho Host original. Publique somente o registro DNS de certs que aponta para esta VPS.
5. Confira HTTPS, `/health`, o login e a ausência de `/validar` e `/api/setup`. Confira de novo os demais sites. Em caso de falha, reverta somente o bloco e o DNS adicionados. Pare apenas o serviço `eprest-certs`, mantendo os volumes.

O backup no servidor usa `docker compose exec eprest-certs node tools/backup.js`. Para copiar ao host, execute `docker compose cp eprest-certs:/app/backups ./copias-servidor`. Guarde a cópia fora da VPS.

## Desenvolvimento

O domínio está em `src/domain.js`, o acesso ao banco em `src/store.js`, os lotes em `src/sheets.js`, o PDF em `src/layout.js` e a entrada por terminal em `src/console.js`. O front-end usa arquivos locais de `public`. O comando `npm run build` gera o pacote executável e os ícones. Os testes usam bancos temporários. Para testar o servidor empacotado, use `TEST_ENTRY=eprest.cjs npm test` em um shell POSIX.

O logo e o ícone vieram das referências da EPREST. As licenças das dependências estão em `LICENCAS.txt` e as das fontes Montserrat e Jost estão em `public/fonts/OFL.txt` e `public/fonts/OFL-Jost.txt`.

## Temas e modelo de certificado

O painel usa o menu horizontal em telas largas e mantém o menu recolhível em telas menores. O ícone de sol ou lua no topo do login e do painel muda a apresentação. A preferência fica neste navegador. Na primeira abertura, o sistema segue o tema do dispositivo.

As novas emissões usam o certificado clássico, com Montserrat regular e negrito incorporada ao PDF. O logotipo fica centralizado e o QR Code aparece acima do AUT ID nas duas faces. As prévias de documentos emitidos na v0.2 mantêm a composição e a fonte originais. A segunda via usa o PDF arquivado. O tema do painel não altera a impressão. Consulte [o guia visual](DESIGN.md).

## Trocar o logotipo

1. Entre como Owner e abra **Configurações → Logotipo**.
2. Clique em **Escolher imagem** e selecione um PNG, JPG ou WebP de até 2 MB. Prefira uma imagem visível sobre branco, sem margens grandes.
3. Confira a prévia e clique em **Salvar logotipo**. Para desfazer uma escolha antes de salvar, use **Cancelar**. Para voltar ao padrão depois de salvar, use **Restaurar original**.

A alteração vale para toda a equipe. A imagem ativa é pública para aparecer no login e no ícone da aba. A nova marca também aparece no menu, nas prévias e nas duas páginas das próximas emissões individuais e em lote. Se houver uma mudança de logo durante a conferência, revise a emissão novamente. Os certificados anteriores preservam a marca da emissão no histórico e na segunda via.

As versões ficam no banco de dados e entram no backup normal. Para avaliar o sistema localmente, extraia o pacote em uma pasta nova. Antes de experimentar com dados existentes, faça um backup e use uma cópia em ambiente separado.
