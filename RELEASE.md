# EPREST Certificados v0.2

- O painel tem temas claro e escuro. A preferência fica salva no navegador.
- Em **Configurações → Logotipo**, o Owner pode escolher, conferir e restaurar a marca. O sistema aceita PNG, JPG e WebP de até 2 MB.
- A marca aparece no login, no menu, no ícone da aba e nas duas páginas dos novos certificados. O modelo A4 horizontal usa Jost, com QR Code e AUT ID nas duas faces.
- A emissão individual e em lote confere se a marca mudou durante a revisão. Os certificados anteriores mantêm as prévias e os PDFs arquivados.
- As versões do logotipo entram no backup do banco. Um utilitário permite testar a atualização em uma cópia e comparar os dados com a versão anterior.

## Instalação e atualização

O ZIP de execução requer Node.js 24.24.0. Para Docker, use o código-fonte da tag v0.2. Faça uma cópia verificada antes de atualizar e mantenha os mesmos volumes. A v0.2 cria a tabela de logotipos automaticamente. Após reiniciar o serviço, entre novamente com a conta existente.

A página externa de consulta continua a cargo do portal EPREST. Os QR Codes preservam o destino configurado.
