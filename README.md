# 0xAI Career vetting system

Plataforma de entrevistas por voz com áreas privadas por empresa. O painel em `/admin` reúne vagas, convites públicos, gravações, avaliações sugeridas e decisões humanas.

## Desenvolvimento com Spec Kit

O repositório usa o Spec Kit 1.4.5 com a integração do Codex. A [constituição do projeto](.specify/memory/constitution.md) define os princípios para a evolução white-label. Abra o Codex na raiz do repositório e use `$speckit-specify` para criar uma especificação. Depois use `$speckit-plan` e `$speckit-tasks` para planejar a implementação.

Para consultar a configuração com o CLI da mesma versão, use [uv](https://docs.astral.sh/uv/).

```sh
uvx --from 'git+https://github.com/github/spec-kit.git@v1.4.5' specify integration status
```

## Executar localmente

Requer Docker com Compose. Crie o arquivo de configuração e preencha `SESSION_SECRET`, `POSTGRES_PASSWORD` e `APP_DATABASE_PASSWORD` com valores distintos. Use a saída de `openssl rand -hex 32` para cada um.

```sh
cp .env.example .env
docker compose -f compose.yaml -f compose.local.yaml up --build
```

Gere um link de ativação para o primeiro administrador e abra o link em um navegador. O link vale por 24 horas. Compartilhe-o diretamente com a pessoa destinatária.

```sh
docker compose run --rm migrate node scripts/organizations.mjs activate 0xai administrador@example.test
```

O modo `mock` usa locução, transcrição e avaliação de teste. A captura do microfone e a entrega das gravações usam o fluxo real em loopback. Para executar sem o contêiner web, use Node.js 24 e PostgreSQL 17. Configure `MIGRATION_DATABASE_URL` com a credencial de migração e `DATABASE_URL` com a credencial de `sphinx_app`. Execute `npm ci`, `node --env-file=.env scripts/migrate.mjs`, `node --env-file=.env scripts/provision-db.mjs` e `npm run dev`.

## Publicar no Coolify

1. Confirme que [career.0x-ai.com](https://career.0x-ai.com) encaminha para a VPS. Com DNS proxied pelo Cloudflare, confirme também o endereço de origem na zona e o modo SSL/TLS. O tráfego público passa pelo Traefik do K3s. No namespace `esfinge-do-plantao`, preserve a rota HTTP pelo hostname e a rota TCP por SNI com TLS passthrough para o proxy do Coolify. O EndpointSlice aponta para o gateway da rede Docker do Coolify nas portas 80 e 443. A rota HTTPS por Host atende o tráfego do Cloudflare com o certificado `career-edge` do cert-manager e valida o certificado do Coolify com SNI `career.0x-ai.com` antes de encaminhar. [Configuração de domínios no Coolify](https://coolify.io/docs/core/networking/domains)
2. Use o recurso dedicado **Esfinge do Plantão**. Para recriá-lo, escolha o repositório `alvaropaco/sphinx-recruiter`, branch `main`, build pack Docker Compose e arquivo `/compose.yaml`.
3. Mapeie somente o serviço `web` para `https://career.0x-ai.com:3017` em **Domains**. O sufixo é a porta interna do serviço. A URL externa usa a porta HTTPS padrão. O serviço `db` fica na rede interna `data`, com volume persistente `interview_data`. [Docker Compose no Coolify](https://coolify.io/docs/docs/applications/builds/docker-compose)
4. Em **Environment Variables**, defina `APP_URL=https://career.0x-ai.com`, `PROVIDER_MODE=live`, as três credenciais locais descritas acima e `OPENAI_API_KEY`, `ELEVENLABS_API_KEY` e `ELEVENLABS_VOICE_ID`. Use a configuração de variáveis de execução do Coolify. O Compose constrói as URLs internas do banco. Os modelos e a voz separada da reunião podem ser configurados com as variáveis em `.env.example`.
5. Faça o deploy. O serviço `migrate` aplica as migrações e provisiona a credencial de execução. O serviço `web` aguarda sua conclusão. Confirme que [o health check](https://career.0x-ai.com/api/health) retorna HTTP 200, que a URL redireciona de HTTP para HTTPS e que o painel pede login.
6. Crie um convite fictício com descrição da vaga no painel. Abra o QR em um celular, permita o microfone e complete as cinco etapas com voz real. Confira as transcrições, a referência da terceira pergunta, o enigma lógico e os trechos de evidência no painel.

As chamadas usam o endpoint Responses com Structured Outputs da OpenAI e os endpoints de síntese e transcrição da ElevenLabs. `ELEVENLABS_ZERO_RETENTION=true` solicita zero retenção em contas cujos planos permitem essa configuração. O descarte no banco da aplicação é independente da retenção do provedor. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [ElevenLabs TTS](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) · [ElevenLabs STT](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)

## Operar a base white-label

A empresa recebe um administrador com conta individual. O administrador concede acesso a recrutadores na aba **Equipe**. Em **Apresentação**, ele pode publicar a marca, a voz e o avatar. Cada vaga pode publicar uma sequência distinta de perguntas com formato, duração e critérios próprios. Uma entrevista em andamento usa as revisões publicadas no início da sessão.

Mantenha `ENABLE_CONFIGURABLE_INTERVIEWS=false` durante a primeira migração. Confirme os convites antigos, as sessões ativas e os resultados históricos da 0xAI. Antes de habilitar novos inícios, retire todas as versões antigas do app e do worker e confirme o acesso com administrador individual. Mantenha `SESSION_SECRET` e o domínio estáveis para preservar os links antigos.

O provisionamento de uma empresa externa é feito pelo operador com `ENABLE_EXTERNAL_COMPANIES=true` na execução do comando `scripts/organizations.mjs create`. A operação recebe o slug, nome, e-mail do primeiro administrador, dias de retenção e um arquivo JSON com o perfil de provedores aprovado. Faça a aprovação depois de verificar a gravação, a retenção e a exclusão em todos os provedores. O arquivo contém `verified`, `deleteConversations`, `backupDays` e `notice`.

```sh
ENABLE_EXTERNAL_COMPANIES=true node scripts/organizations.mjs create acme "Acme Careers" admin@example.test 90 ./perfil-acme.json
node scripts/organizations.mjs voice acme "Voz da empresa" VOICE_ID AGENT_ID VERSION_ID
node scripts/organizations.mjs avatar acme "Avatar da empresa" ./avatar.glb ./poster.png
```

Execute os comandos com `APP_URL` e `MIGRATION_DATABASE_URL` no ambiente do operador. Para arquivos locais no Compose, monte o diretório no contêiner de migração. O agente de voz deve ser autenticado e ter uma versão fixa que use a voz aprovada. A voz padrão do fluxo configurável usa `CONFIGURABLE_DEFAULT_AGENT_ID`, `CONFIGURABLE_DEFAULT_AGENT_VERSION` e `CONFIGURABLE_DEFAULT_VOICE_ID`. O avatar encomendado deve ser um GLB autocontido com morph target `jawOpen` e imagem estática de reserva.

Faça backup e ensaie a restauração antes da migração. Se houver dados de outra empresa ou do fluxo configurável, desative novos inícios e use uma imagem com isolamento por empresa ou uma correção progressiva. Ao restaurar um backup, reaplique os registros de exclusão antes de liberar o tráfego. O [guia de verificação](specs/001-white-label-foundation/quickstart.md) detalha a sequência.

## Comportamento operacional

- Cada convite pode ter validade definida ou não expirar e se vincula ao navegador no primeiro início. O candidato informa seu e-mail para contato. O fragmento da URL guarda o token e o servidor armazena seu hash. O valor recuperável para compartilhar fica criptografado até a sessão começar. Preservar o cookie e a URL permite retomar no mesmo navegador.
- Novos convites exigem uma descrição de vaga. A IA prepara um caso e perguntas relacionadas à vaga; a quinta etapa seleciona um enigma lógico inédito da lista fornecida. A reserva é serializada no PostgreSQL e os textos e fatos são comparados para evitar repetições. Se a geração falhar, o candidato pode tentar novamente; se os enigmas acabarem, o painel informa o esgotamento. Entrevistas e convites antigos sem descrição preservam o fluxo anterior de três etapas e o banco anterior de dez cenários.
- O prazo é de 90 segundos a partir do fim da sequência de áudio. O cliente para a captura no prazo e usa até 25 segundos adicionais para entregar dados já capturados durante uma interrupção de conexão. O servidor conclui a etapa com os dados recebidos quando termina essa janela. A retomada e o replay preservam o prazo original.
- O navegador envia blocos de áudio durante a etapa e mantém os blocos pendentes em IndexedDB quando disponível. Nas salas ao vivo, o áudio das respostas orais é preservado no banco para reprodução privada e transcrição; a ElevenLabs processa a voz. Falhas de processamento são tentadas novamente. O painel permite reprocessar uma sessão que esgotou as tentativas automáticas.
- Mantenha `SESSION_SECRET` estável entre deploys para preservar os links de convites pendentes e as sessões administrativas existentes. Faça backup do volume do Postgres antes de alterações de infraestrutura.

## Testes

`npm test` valida o banco inicial e o limite de frases. Para o teste de integração, use um PostgreSQL 17 **descartável e vazio**, `PROVIDER_MODE=mock` e `APP_URL=http://127.0.0.1:3017` com essa porta livre.

```sh
npm ci
npm run build
node --env-file=.env scripts/migrate.mjs
npx playwright install chromium
node --env-file=.env tests/integration.mjs
```

O teste legado decodifica o QR do painel, roda a entrevista em Chromium com viewport móvel e microfone simulado, aguarda um prazo real, testa reservas simultâneas e reinicia o servidor antes de consultar os resultados persistidos. O workflow de verificação usa bancos descartáveis com os papéis de migração e execução separados. Execute também `npm run test:white-label` no banco migrado e `npm run test:upgrade` em um banco vazio dedicado. Use `ADMIN_PASSWORD` somente como fixture do teste legado e configure `TEST_DATABASE_URL` para as operações de preparação da suíte.

### Sala de voz

Para a sala de voz dos convites legados, configure `ELEVENLABS_AGENT_ID` em produção. O agente deve exigir autenticação por URL assinada, permitir sobrescrever apenas a primeira mensagem e o texto do prompt e estar configurado com `record_voice=false`. A aplicação obtém a URL assinada no servidor. O áudio flui entre o navegador e a ElevenLabs, enquanto os trechos transcritos são enviados à aplicação e persistidos com identificação de evento para evitar duplicatas.

O servidor inicia o prazo quando a primeira mensagem termina. Na segunda etapa, o candidato lê e escreve no painel. A sala continua disponível para esclarecimentos. O candidato pode dizer “terminei”, “concluí” ou “finalizei” para enviar uma resposta oral. Também pode usar o botão de conclusão. A terceira etapa é gerada a partir de uma resposta anterior. Em caso de reconexão, o prazo já iniciado é preservado.

Quando a sala de voz está habilitada, a transcrição é tratada como dado da entrevista e a gravação de voz no agente deve estar desativada. A configuração de retenção de transcrições no provedor deve seguir a política da organização.
