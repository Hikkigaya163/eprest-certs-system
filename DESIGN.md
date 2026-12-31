# EPREST Certificados · Guia visual

Esta edição aplica a direção B ao painel e a direção C com desenho modernista ao documento. O arquivo de estilos é `public/style.css`. A escolha visual fica em `eprest-tema` no navegador, com valores `light` ou `dark`. Sem preferência salva, o tema acompanha o dispositivo.

## Paleta do painel

| Função | Claro | Escuro |
|---|---|---|
| Fundo | #F3F6FA | #0B1421 |
| Superfície | #FFFFFF | #142235 |
| Campo | #FFFFFF | #0F1C2E |
| Texto | #112945 | #EEF4FC |
| Texto auxiliar | #5B6C83 | #B2C2D6 |
| Divisórias | #DCE4EE | #304158 |
| Navegação | #092746 | #091E34 |
| Ação principal | #1756AD | #8BBCFF |
| Foco | #1756AD | #FFCA4B |

Os estados válido, a vencer, vencido e suspenso usam respectivamente verde, âmbar, vermelho e cinza. A leitura combina rótulo e cor. O amarelo da marca sublinha a página ativa.

## Composição

- Montserrat nos títulos, botões e marca. Arial ou a fonte sem serifa do sistema em campos, listas, datas e textos de apoio. Títulos de página entre 25 e 30 px no painel. Valores tabulares no histórico.
- Conteúdo de até 1440 px. Módulo de 4 px, intervalos menores dentro dos campos e maiores entre grupos. Superfícies com raio de 8 px, campos de 5 px e diálogos de 12 px. Sombras discretas. Ícones Lucide locais.
- Acima de 1050 px, o cabeçalho dispõe as seis áreas em uma faixa horizontal. Abaixo desse limite, o menu recolhível dá acesso às mesmas áreas. O editor se empilha até 910 px e a emissão até 810 px. A tabela do lote vira blocos identificados até 910 px. A do histórico faz essa transição até 700 px.
- Foco visível pelo teclado, controle ativo sublinhado, resposta de cor em 150 ms e respeito à preferência de movimento reduzido. As abas Frente e Verso e os diálogos preservam as ações da v0.1.

## Certificado

O documento mede 841,89 × 595,28 pt, A4 horizontal. O cabeçalho das duas páginas deixa o espaço central livre. O logotipo se alinha à margem esquerda e ocupa até 162 × 66 pt, preservando as proporções do arquivo. À direita ficam o QR e o AUT ID. Linhas finas separam as áreas. Os títulos usam azul EPREST e marinho, com um detalhe amarelo sob o título. A frente destaca o aluno e o curso. O verso numera o programa e encerra com o local e os dados da instituição.

A Jost regular e negrito acompanha o pacote sob a SIL Open Font License. A Montserrat atende a edição clássica e as linhas com caracteres ausentes da Jost. A prévia SVG e o PDF partem das mesmas operações de desenho. O QR mantém o destino configurado e o AUT ID logo abaixo nas duas páginas. A empresa continua restrita ao painel.

## Aplicação da marca

O Owner seleciona uma imagem e confere o resultado em fundo branco. A marca personalizada conserva as cores originais nos dois temas. O navegador redimensiona a imagem para caber em 1024 × 480 px, sem ampliar a original. O servidor recebe os pixels, gera o PNG e salva cada versão na tabela `logos`, criada automaticamente no banco local. A imagem ativa aparece no login. O acesso ao histórico exige sessão.

O campo `artwork` no registro de emissão identifica a composição. Registros sem esse campo usam o modelo clássico. O valor `modern` preserva o desenho geométrico anterior. As novas emissões usam `editorial` e guardam em `brand` a referência à imagem usada na confirmação, ou um valor nulo para a marca original. O PDF arquivado permanece intacto. A troca não requer fontes externas nem novas dependências.
