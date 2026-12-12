# Mega English

PWA pessoal para aprender inglês pelo método de **mineração de sentenças**: textos com áudio,
input compreensível (i+1) e repetição espaçada com **FSRS**. O ChatGPT faz o papel de professor;
o app guarda, agenda as revisões e mede o progresso.

- Funciona offline, instala no iPhone pelo Safari, modo claro e escuro, layout de desktop.
- Sem assinatura, sem API paga e sem servidor obrigatório. Os dados ficam no seu aparelho
  (IndexedDB).
- Sincronização opcional e gratuita entre aparelhos via **Gist secreto do GitHub**.
- Servidor **MCP** opcional para o ChatGPT ler o seu desempenho e enviar cartões direto para o app.

## Funcionalidades

| Área | O que faz |
|---|---|
| **Início** | Revisões pendentes, novas liberadas, total minerado, sequência, tempo, retenção, calendário de atividade (18 semanas), previsão de carga (14 dias). |
| **Revisão** | FSRS (`ts-fsrs`) com Again/Hard/Good/Easy e o próximo intervalo de cada botão. Modos reconhecimento, escuta e lacuna. Desfazer, editar, suspender ou excluir durante a sessão. Atalhos `Espaço` e `1`–`4`. |
| **Agendamento** | 10 novas por dia (ajustável). Atrasadas primeiro. Se a carga passa do limite, as novas caem pela metade; acima do dobro, pausam. Dia começa às 4h. Retenção desejada e intervalo máximo ajustáveis. |
| **Mineração** | Busca, filtros (estado, nível, tag, suspensos, duplicatas, lixeira), ordenação, ações em lote, detecção de duplicatas (exata, mesma frase, mesma expressão, parecida). |
| **Cartão** | Sentença, expressão-alvo, forma destacada, significado no contexto, tradução, nuance, exemplos, IPA, áudio (arquivo, URL ou voz do aparelho), fonte, nível, tags, data e histórico completo de revisões. |
| **Textos** | Biblioteca com nível, tema, áudio, interpretação e correções do ChatGPT. Leitor com fonte ajustável, leitura em voz alta frase a frase com destaque, e toque nas palavras para criar cartões. |
| **Importação** | JSON, CSV/TSV, texto estruturado e linhas com `|`, com prévia, validação e duplicatas → [docs/IMPORT_FORMAT.md](docs/IMPORT_FORMAT.md). |
| **Progresso** | Retenção ao longo do tempo, sentenças por dia, evolução semanal e mensal, maturidade, carga futura (30 dias), expressões mais difíceis, histórico de erros. Relatórios em Markdown para colar no ChatGPT. |
| **Dados** | Backup completo (com áudios), restauração (substituir ou mesclar), snapshots automáticos internos, lixeira, migrações de esquema. |

## Rotina sugerida

1. Peça ao ChatGPT um texto i+1 (em **Ajustes → Guia** há o fluxo completo).
2. Cole o texto em **Textos**, leia, ouça e escreva a sua interpretação.
3. Minere as expressões tocando nas palavras, ou peça ao ChatGPT o JSON e importe em
   **Mineração → Importar**.
4. Faça a revisão diária.
5. Uma vez por semana, em **Progresso**, toque em **Copiar relatório para o ChatGPT** e cole na
   conversa. Ele vai saber o que você está errando.

## Desenvolvimento

Requer Node 20 ou superior.

```bash
cd apps/mega-english
npm install
npm run dev          # http://localhost:5173
npm test             # testes unitários e de integração (Vitest + fake-indexeddb)
npm run typecheck    # app + servidor
npm run build        # gera dist/
npm run e2e          # build já feito → Playwright simulando iPhone 13 (15 fluxos)
npm run mcp:test     # sobe o servidor MCP e testa autenticação e as 7 ferramentas
```

Estrutura:

```
src/core      lógica pura (FSRS, fila, importadores, duplicatas, estatísticas, backup), sem DOM
src/db        Dexie (IndexedDB): esquema, migrações e repositório
src/lib       roteamento, voz (Web Speech), arquivos, sincronização, plataforma
src/screens   telas
server        servidor MCP (Node), reutiliza src/core
tests         Vitest
e2e           Playwright
```

## Publicação (grátis)

O app é estático. Qualquer hospedagem de arquivos serve, desde que use **HTTPS**, que o iPhone
exige para instalar e funcionar offline.

### GitHub Pages (este repositório)

A versão compilada fica em `english/`, na raiz do repositório:

```bash
cd apps/mega-english && npm run build:pages   # gera ../../english
```

Com o Pages servindo a branch `main` na raiz (**Settings → Pages → Deploy from a branch → main
/ (root)**), o app fica em:

**https://luisalbrodrigues1-a11y.github.io/Pedacinho/english/**

O app da cantina, na raiz, não é afetado. Cada um tem o seu service worker e escopo.

### Alternativas

- **Netlify Drop**: arraste a pasta `english/` (ou `dist/`) para app.netlify.com/drop.
- **Cloudflare Pages / Vercel**: projeto apontando para `apps/mega-english`, com comando
  `npm run build` e saída `dist`.

### Instalar no iPhone

Abra o endereço no **Safari** → **Compartilhar** → **Adicionar à Tela de Início**. Abra sempre pelo
ícone. Instalado, o app ganha armazenamento próprio e não sofre a limpeza automática do
Safari (veja abaixo).

## Armazenamento: limitações e como se proteger

Os dados ficam no **IndexedDB do navegador**. Isso tem limites reais:

- **Safari (aba comum)**: pode apagar os dados de um site não visitado há cerca de 7 dias.
  **Instale na Tela de Início**, onde essa regra não se aplica ao app.
- Apagar os dados do Safari ou desinstalar o app **apaga tudo**.
- Cada navegador e cada aparelho tem um banco separado.
- O app pede armazenamento persistente. Em **Ajustes → Backup** você vê se foi concedido e
  quanto espaço está em uso.

Proteções incluídas:

1. **Backup completo** (JSON com cartões, histórico FSRS, textos, tempo, ajustes e áudios). Salve
   no app Arquivos ou no iCloud Drive. O Início lembra você quando o último backup tem mais de
   7 dias.
2. **Snapshots internos**: um por dia e outro antes de cada importação ou restauração (os 10 mais
   recentes, sem áudio). Servem para desfazer um erro de uso, **não** para recuperar dados se o
   navegador apagar tudo.
3. **Lixeira**: exclusões são reversíveis até você esvaziá-la.
4. **Sincronização via Gist**: além de sincronizar, funciona como uma cópia fora do aparelho.

## Sincronização entre aparelhos (opcional)

Em **Ajustes → Sincronização**:

1. Em github.com → Settings → Developer settings → **Fine-grained tokens**, crie um token. Em
   *Account permissions*, dê a **Gists** acesso *Read and write* e nada mais.
2. Cole o token no app. Repita em cada aparelho; o mesmo Gist é encontrado automaticamente.

Como funciona: um Gist **secreto** guarda `mega-english-sync.json.gz.b64` (os dados sem os áudios,
comprimidos). A mesclagem é campo a campo: o conteúdo vem da edição mais recente e o estado
FSRS vem da revisão mais recente. O histórico de revisões é unido, e exclusões definitivas
se propagam.

**Segurança:** o token fica apenas no `localStorage` do aparelho. Ele nunca entra no código, nos
backups, no Gist ou em qualquer servidor do app. Um Gist secreto não aparece em buscas, mas quem
tiver o link consegue abri-lo. Não compartilhe o link.

## Servidor MCP para o ChatGPT (opcional)

Permite que o ChatGPT, onde houver suporte a conectores MCP personalizados, consulte o seu
desempenho e adicione cartões e textos sem copiar e colar. O servidor lê e grava **o mesmo arquivo
do Gist** que o app sincroniza. Por isso, a sincronização precisa estar ativa no app.

| Ferramenta | Para quê |
|---|---|
| `add_cards` | Adiciona cartões (valida, localiza o alvo, ignora duplicatas). |
| `add_text` | Salva um texto com interpretação, correções e as sentenças mineradas. |
| `search_vocabulary` | Procura no que já foi minerado, para não repetir. |
| `get_due_cards` | Cartões vencidos hoje e novas liberadas. |
| `get_review_history` | Respostas dos últimos dias, com filtro por expressão. |
| `get_learning_statistics` | Relatório completo de desempenho. |
| `get_weak_vocabulary` | Expressões frágeis, para guiar o próximo texto i+1. |

Variáveis de ambiente (**somente no servidor**, nunca no app):

| Variável | Valor |
|---|---|
| `MCP_SECRET` | Segredo aleatório com 24 caracteres ou mais: `openssl rand -hex 24`. |
| `GITHUB_TOKEN` | Um token fine-grained **separado**, só com Gists *Read and write*. |
| `GIST_ID` | O ID do Gist. Em **Ajustes → Sincronização**, toque no ID para copiar. |
| `PORT` | Opcional (padrão 8787). |

Rodar localmente:

```bash
MCP_SECRET=... GITHUB_TOKEN=... GIST_ID=... npm run mcp
# ou, sem GitHub: MCP_SECRET=... DATA_FILE=./dados.txt npm run mcp
```

**Hospedagem gratuita (exemplo: Render)**: crie um *Web Service* a partir deste repositório com:

- **Root directory**: `apps/mega-english`
- **Build**: `npm ci`
- **Start**: `npm run mcp`
- **Variáveis**: as da tabela acima

No plano gratuito, o serviço “dorme” após um período sem uso, e a primeira chamada pode levar
perto de um minuto. O endpoint `/health` serve para testar.

**Autenticação**: toda chamada exige o segredo, de uma de duas formas:

- `Authorization: Bearer <MCP_SECRET>`, ou
- a URL `https://seu-servico/mcp/<MCP_SECRET>`, para clientes que só aceitam URL.

Sem o segredo, o servidor responde `401`. A comparação é feita em tempo constante.

No ChatGPT, adicione um conector MCP personalizado (em geral em Configurações → Conectores ou
Apps, no modo de desenvolvedor) com a URL secreta. Trate essa URL como uma senha. Se ela vazar,
troque o `MCP_SECRET`.

Depois que o ChatGPT adicionar cartões, eles aparecem no app na próxima sincronização, que é
automática ao abrir.

## Licença

Uso pessoal.
