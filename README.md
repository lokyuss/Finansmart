# FinanSmart

MVP acadêmico de gestão financeira pessoal em português. O frontend usa React e TypeScript. A API em Node.js e Express grava os dados em PostgreSQL. A aplicação e a API compartilham a mesma origem.

## Executar no computador

Instale Node.js 22.12 ou superior. Abra um terminal nesta pasta e execute os comandos abaixo.

```sh
npm ci
npm run dev
```

Abra [o FinanSmart local](http://127.0.0.1:4100) e escolha **Explorar demonstração**. Cada demonstração cria uma conta isolada com 12 lançamentos fictícios e um orçamento de R$ 3.800,00 no mês corrente. O botão de saída exclui essa conta demonstrativa. A opção **Criar conta** abre uma conta persistente com categorias iniciais e histórico vazio. Para o projeto acadêmico, você pode usar um endereço fictício, como estudante@example.test.

Por padrão, o PGlite executa o motor PostgreSQL dentro do processo Node e salva os arquivos em `.data/`. Use um processo por diretório de dados. Encerre o servidor com Ctrl+C antes de alternar os modos de execução. A porta pode ser ajustada em `.env`.

## Usar o servidor PostgreSQL

1. Copie `.env.example` para `.env` e descomente a linha `DATABASE_URL`. Ela aponta para o serviço definido em `compose.yaml`. Também é possível informar uma conexão própria com permissão para criar tabelas.
2. Com o Docker em execução, rode `docker compose up -d db` e aguarde o serviço ficar saudável em `docker compose ps`.
3. Execute `npm run dev`. A aplicação aplica as migrações pendentes na primeira conexão. Para aplicá-las separadamente, execute `npm run db:init` (encerre antes qualquer processo que use o mesmo diretório PGlite).
4. Para encerrar o banco, execute `docker compose down`. Os registros ficam no volume nomeado. O banco embarcado e o servidor externo usam armazenamentos independentes.

O serviço web e a porta do banco do Compose ficam vinculados à interface local. As credenciais do Compose destinam-se ao desenvolvimento.

## Primeiro deploy no Render Free com Neon

1. Envie o projeto ao GitHub com `package.json`, `package-lock.json`, `db/`, `server/` e o restante dos arquivos de código. O `.gitignore` exclui credenciais em arquivos `.env`, o banco local em `.data/`, dependências e o build.
2. No Neon, crie um projeto e abra **Connect**. Selecione o banco e um usuário com permissão para criar tabelas e índices. Copie a URL de conexão completa, incluindo os parâmetros de TLS. [Conexão com o Neon](https://neon.com/docs/get-started/connect-neon)
3. No Render, crie um **Web Service**, conecte o repositório e escolha **Node** e o plano **Free**. Use a pasta que contém `package.json` como **Root Directory**. Se o arquivo estiver na raiz do repositório, deixe o campo vazio. [Configuração de serviços web](https://render.com/docs/web-services)
4. Preencha os campos abaixo antes de iniciar o deploy. O Render fornece `PORT`, `RENDER` e `RENDER_EXTERNAL_URL` automaticamente. [Variáveis do Render](https://render.com/docs/environment-variables)

| Campo no Render | Valor |
| --- | --- |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Environment · `NODE_ENV` | `production` |
| Environment · `DATABASE_URL` | URL copiada do Neon, armazenada apenas no painel |

O build compila o frontend com TypeScript e Vite. Ao iniciar, o servidor aplica as migrações 001 a 003 em uma transação e só então atende requisições. Para conferir o primeiro deploy, abra a URL HTTPS do serviço, crie uma conta de teste, saia e entre novamente. No editor SQL do Neon, `SELECT version FROM schema_versions ORDER BY version;` deve retornar as versões 1, 2 e 3.

## Roteiro de demonstração

1. Abra a demonstração. Confira receitas de **R$ 6.050,00**, despesas de **R$ 2.672,40** e saldo mensal de **R$ 3.377,60**.
2. Em **Categorias**, crie uma categoria de despesa chamada **Educação**.
3. Em **Novo lançamento**, registre **Material de estudo**, na categoria Educação, por **R$ 47,90**, com data no mês exibido. Confira o novo saldo de **R$ 3.329,70** e a participação de Educação no gráfico.
4. Em **Meu orçamento**, altere o limite para **R$ 4.500,00**. O disponível passa a **R$ 1.779,70**. Se as despesas ultrapassarem o limite, o painel mostra o excedente.
5. Troque o mês para consultar um período vazio. Volte ao mês anterior e verifique os lançamentos. Em **Lançamentos**, é possível filtrar por tipo e excluir um item registrado por engano.
6. Em **Lançamentos**, escolha **Editar** ao lado de **Material de estudo**. Corrija o valor ou a categoria e salve. Para testar a mudança de período, altere a data para outro mês. A lista abre o mês da nova data e os totais de ambos os meses refletem a correção. A edição também está disponível em **Últimos lançamentos** na visão geral.

O saldo mensal soma receitas e subtrai despesas do mês selecionado. A curva acumula os movimentos a partir de zero no início de cada mês. O orçamento considera apenas despesas.

## Organização e modelo de dados

| Caminho | Conteúdo |
| --- | --- |
| `src/` | Telas de acesso, dashboard, gráficos, formulários e comunicação com a API |
| `server/app.mjs` | Autenticação, consulta mensal e operações financeiras |
| `server/db.mjs` | Conexão, transações e migração versionada |
| `server/fixtures.mjs` | Categorias iniciais e lançamentos inteiramente fictícios |
| `db/001_initial.sql` | Tabelas, chaves, validações e índices |
| `db/002_registration.sql` | Unicidade do e-mail normalizado e atualização de endereços legados |
| `server/rate-limit.mjs` | Limite de tentativas de autenticação por IP |
| `tests/finance.test.mjs` | Teste integrado por HTTP em uma base isolada |
| `tests/registration.test.mjs` | Cadastro, segurança, migração, concorrência e persistência em disco |

Cada usuário possui sessões, categorias, lançamentos e orçamentos. A chave composta do lançamento vincula usuário, categoria e tipo de movimentação. O orçamento possui uma chave única por usuário e mês. Valores monetários são inteiros em centavos. A data financeira é do tipo `date`.

As senhas são derivadas com scrypt e sal individual. O navegador recebe um cookie HTTP-only com um token aleatório. A API armazena o hash do token, verifica a expiração e restringe as consultas ao usuário da sessão.

## Cadastro de clientes

Cliente é a própria entidade `users`; não há uma tabela adicional de clientes. Na tela inicial, escolha **Criar conta**. Preencha nome completo, e-mail, senha e confirmação da senha. A senha deve ter de 8 a 128 caracteres e é preservada exatamente, inclusive espaços. O botão **Mostrar senhas** alterna a visibilidade dos dois campos. Nome e e-mail têm espaços externos removidos; o e-mail é convertido para minúsculas.

O cadastro apresenta validações em português, bloqueia envios repetidos enquanto processa e mostra uma confirmação de sucesso. **Acessar minhas finanças** abre a conta autenticada, com categorias iniciais próprias, sem lançamentos ou orçamento da demonstração. Após sair, use **Entrar** com o mesmo e-mail e senha.

O endpoint `POST /api/register` exige JSON com `name`, `email`, `password` e `passwordConfirmation`, além do cabeçalho `X-FinanSmart: 1`. Retorna `201` com apenas `id`, `name` e `isDemo`, além do cookie de sessão. Dados inválidos retornam `400`, e-mail já cadastrado retorna `409` e excesso de tentativas retorna `429` com `Retry-After`. A confirmação nunca é persistida, e senha/hash não são enviados nas respostas nem nos logs da API.

A API aceita alterações apenas com o cabeçalho próprio, JSON e origem compatível com a aplicação, sem habilitar CORS. O limite compartilhado de cadastro, login e demonstração é de 20 tentativas por IP a cada 15 minutos. Ele fica na memória do processo, reinicia junto com o servidor e não usa `X-Forwarded-For`. Isso corresponde ao servidor local atual; múltiplas instâncias exigiriam um limitador compartilhado e configuração explícita de proxy.

### Atualizar uma instalação existente

Encerre o servidor antes de executar os comandos na pasta deste projeto:

```sh
npm ci
npm run db:init
npm run dev
```

Não exclua `.data/`: ela contém as contas e finanças locais. A migração `002_registration.sql` cria um índice único sobre `lower(btrim(email))`, garantindo unicidade inclusive em requisições simultâneas, e normaliza os e-mails existentes. IDs, hashes de senha, sessões e registros financeiros são preservados. As migrações são transacionais, versionadas e podem ser executadas novamente.

Se uma base modificada fora da API contiver e-mails equivalentes em contas diferentes, a migração interrompe e reverte todas as alterações. Resolva os endereços conflitantes com os responsáveis pelas contas e execute novamente; nenhuma conta é apagada ou mesclada automaticamente.

### Conferência manual

1. Abra `http://127.0.0.1:4100` e selecione **Criar conta**. Envie o formulário vazio, depois experimente e-mail inválido, senha curta e confirmação diferente; confira as mensagens.
2. Cadastre um nome completo e um e-mail de teste. Verifique a opção de mostrar/ocultar, a confirmação de sucesso e o painel vazio.
3. Saia e tente cadastrar o mesmo e-mail com letras maiúsculas. Deve aparecer **Este e-mail já possui uma conta**.
4. Reinicie o servidor e entre com a conta criada. Se a senha tiver espaços nas extremidades, informe-os também no login.
5. Saia e abra **Explorar demonstração** para conferir os lançamentos fictícios, categorias, orçamento e edição existentes.

`npm test` cobre também concorrência, gravação com scrypt/sal, preservação dos dados na migração, rejeição de requisições indevidas e login após fechar/reabrir um banco em disco. Os testes de cadastro usam bancos PGlite isolados e um diretório temporário, sem alterar `.data/`. `TEST_DATABASE_URL` se aplica à suíte financeira; a suíte de cadastro sempre usa PGlite. Nenhum serviço é publicado na internet.

## Validação

- `npm test` executa os testes da API em um PostgreSQL embarcado em memória. Para repetir o teste contra um PostgreSQL externo, defina `TEST_DATABASE_URL` com a conexão de um banco dedicado de teste.
- `npm run build` verifica os tipos e gera o frontend em `dist/`.
- `npm start` serve a versão compilada e a API no mesmo endereço local. Execute o build primeiro e encerre o servidor de desenvolvimento antes de reutilizar a porta.

## Segunda fase · Inteligência artificial

| Entrega | Dados e método | Critério de avaliação |
| --- | --- | --- |
| Sugerir a categoria de uma despesa | Gerar descrições fictícias rotuladas, com variações de estabelecimento, abreviação e acentuação. Comparar palavras-chave com TF-IDF e regressão logística. Mostrar a sugestão no formulário, com confirmação ou correção pelo usuário. | Separar treino e teste por família de descrições. Medir macro-F1, comparar com a regra inicial e inspecionar confusões entre categorias. Usar validação para escolher o limiar abaixo do qual a categoria fica em aberto. |
| Projetar o saldo para 30 dias | Gerar séries diárias fictícias com salários recorrentes, gastos variáveis e eventos pontuais. Partir de um saldo inicial sintético conhecido e acumular fluxos previstos. Comparar média móvel e repetição do padrão semanal. | Avaliar janelas cronológicas sucessivas, usando somente o histórico anterior a cada previsão. Medir erro absoluto médio em reais por horizonte e comparar com a hipótese de saldo constante. |

Para reproduzir os experimentos, a equipe deverá registrar a semente do gerador, o cenário, os cortes de treino e teste e as métricas. O MVP atual utiliza apenas os registros cadastrados e a demonstração sintética.

## Integração interdisciplinar

Engenharia de software sustenta os requisitos e testes dos fluxos. Banco de dados sustenta a modelagem e o isolamento entre usuários. Educação financeira orienta o cálculo de saldo e orçamento. Estatística e IA entram na segunda fase com a avaliação dos classificadores e das projeções.

## Comunidade: fórum e orçamentos

O menu principal abre **Fórum** para conversas e **Orçamentos** para a galeria de publicações. As duas áreas exigem uma conta pessoal autenticada e dão acesso ao perfil social, à privacidade e, para moderadores, à moderação. **Meu orçamento** abre o controle de despesas do mês.

- Fórum: temas educativos, busca por título, paginação, respostas, edição/exclusão própria, respostas úteis e favoritos.
- Orçamentos: busca e filtros por contexto/situação na publicação, cartões, gráfico com tabela equivalente, referências salvas e rascunho vinculado via “Perguntar no fórum”.
- Perfil social: nome de exibição editável separado do nome cadastral; o padrão é “Participante”. As APIs de comunidade não retornam e-mail ou nome cadastral.
- Bloqueios: conteúdo ocultado em ambas as direções, com impedimento de novas respostas, reações, favoritos, denúncias e vínculos entre os envolvidos. Desbloqueio disponível no perfil social.
- Denúncias: motivo obrigatório; cada pessoa pode denunciar um conteúdo uma vez. Moderação restrita pode consultar denúncias e ocultar tópicos, respostas ou orçamentos. Respostas de tópicos ocultos também ficam inacessíveis.

### Publicação e privacidade

Escolha mês, título/descrição, categorias e contextos opcionais. O modo inicial é percentual. O orçamento pessoal possui somente limite mensal geral: os planejamentos por categoria são informados **exclusivamente para a publicação**, sem alterar esse limite. Valores monetários entram e são armazenados como centavos inteiros.

O backend calcula o realizado apenas dos registros da própria conta. Planejado e realizado usam a mesma receita mensal como base percentual, sem redistribuir categorias omitidas ou limitar em 100%. Receita zero/negativa impede percentuais; o autor pode mudar o mês ou usar reais. A publicação percentual armazena somente nomes das categorias selecionadas e percentuais, sem receita, valores absolutos, IDs de categorias, transações ou estabelecimentos.

A prévia é calculada e guardada no servidor por 30 minutos. Confirmar publica **exatamente a prévia conferida**, mesmo se os lançamentos mudarem entre a prévia e a confirmação. Para incluir mudanças recentes, volte e gere uma nova prévia. A confirmação é transacional e só pode consumir a prévia uma vez. A situação do mês registra o estado **na publicação**, não muda retroativamente. Meses futuros não são aceitos.

Título, descrição e contextos podem ser editados; a tabela financeira é fixa. Excluir remove acesso direto, galeria e favoritos. Tópicos vinculados conservam apenas a indicação de orçamento removido/indisponível, sem copiar seus números. Textos são renderizados pelo React sem HTML arbitrário. O autor deve revisar também os textos e nomes de categorias para evitar divulgar informações privadas voluntariamente.

### Executar e validar

```powershell
npm install
npm run dev
# Em outro terminal:
npm test
npm run build
```

O início normal aplica automaticamente as migrações 001–003. Para aplicá-las separadamente, execute `npm run db:init`. O servidor usa PostgreSQL quando recebe `DATABASE_URL`. Essa variável é obrigatória no Render. Na execução local, o padrão é PGlite em `.data/`, com um único processo por diretório. Para servir o build local, execute `npm run build` e `npm start`.

A migração `db/003_community.sql` adiciona tabelas próprias e não modifica registros financeiros, contas ou sessões existentes. `schema_versions` controla sua aplicação em transação. As rotas estão em `/api/community`; preservam o cookie e as verificações CSRF existentes (`X-FinanSmart`, JSON, Origin e Sec-Fetch-Site). As listas aceitam `page` e `limit` (padrão 12, máximo 50). Há limites por usuário/hora persistidos no banco: 20 tópicos, 60 respostas, 10 orçamentos, 60 prévias e 15 denúncias. Ao atingir o limite, a API responde 429.

### Configurar moderador local

Não há senha ou conta padrão e o frontend nunca atribui esse papel. Cadastre uma conta pessoal normalmente. Obtenha o UUID da sua própria conta autenticada em `/api/me` (campo `id`) e, em terminal local com acesso ao banco, execute:

```powershell
# Para PGlite, encerre o servidor antes de executar este comando.
node scripts/moderator.mjs <UUID-da-conta> grant
# Para revogar:
node scripts/moderator.mjs <UUID-da-conta> revoke
```

Reinicie o servidor e reabra **Fórum** ou **Orçamentos** para carregar o papel. O script usa a mesma configuração de banco da aplicação, não cria contas/credenciais e rejeita contas de demonstração. A atribuição só deve ser feita por quem administra o banco local.

### QA isolado no navegador

```powershell
npm run build
node tests/browser-server.mjs
```

Abra `http://127.0.0.1:4178`. Este servidor de QA utiliza somente PGlite em memória, começa vazio e descarta seus dados ao encerrar. Cadastre contas demonstrativas nessa instância para verificar fórum, orçamento, prévia, exclusão e layouts de desktop/celular. Não use contas ou dados pessoais reais. Ele não modifica `.data`.

### Limites desta versão

Validação em 18/11/2026: os 21 testes passaram (9 cenários de comunidade e 12 existentes), assim como o build TypeScript/Vite. Em navegador com banco PGlite isolado, foram conferidos cadastro, tópico, resposta, prévia percentual, confirmação, galeria e rascunho vinculado sem publicação automática. Layouts de 1440px e 390px foram conferidos; o orçamento não apresentou transbordamento horizontal. A suíte também rejeita entradas malformadas de categorias com erro 400.

Experiências não são verificadas como orientação profissional. Não há mensagens privadas, seguidores, notificações em tempo real, upload, recomendações por IA nem cópia automática para finanças pessoais. Moderação permite ocultar, sem painel de recursos/restauração ou notificações. O servidor limita publicações e listas; não há pesquisa de usuários ou exposição de perfis cadastrais. Esta entrega foi validada com PGlite; execução em PostgreSQL nativo requer validação no ambiente configurado.
