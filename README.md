# 0xAI Career vetting system

Entrevista individual para trabalho de operações, comunicação em inglês e uso de IA. O painel privado em `/admin` cria convites e reúne as respostas, a avaliação sugerida e a revisão humana.

## Executar localmente

Requer Docker com Compose. Crie o arquivo de configuração e preencha `ADMIN_PASSWORD`, `SESSION_SECRET` e `POSTGRES_PASSWORD` com valores distintos. Use a saída de `openssl rand -hex 32` para cada um.

```sh
cp .env.example .env
docker compose -f compose.yaml -f compose.local.yaml up --build
```

Abra [o painel local](http://localhost:3000/admin), entre com `ADMIN_PASSWORD` e gere um convite fictício. O modo `mock` usa trechos de reunião gravados para teste, uma locução simulada em português e resultados determinísticos de transcrição e avaliação. A captura do microfone e as gravações temporárias passam pelo fluxo real. O endereço de loopback serve para o navegador no mesmo computador.

Para desenvolvimento sem o contêiner web, use Node.js 24 e um PostgreSQL 17 local. Configure `DATABASE_URL` em `.env`, rode `npm ci`, `node --env-file=.env scripts/migrate.mjs` e `npm run dev`.

## Publicar no Coolify

1. Confirme que [career.0x-ai.com](https://career.0x-ai.com) encaminha para a VPS. Com DNS proxied pelo Cloudflare, confirme também o endereço de origem na zona e o modo SSL/TLS. O tráfego público passa pelo Traefik do K3s. No namespace `esfinge-do-plantao`, preserve a rota HTTP pelo hostname e a rota TCP por SNI com TLS passthrough para o proxy do Coolify. O EndpointSlice aponta para o gateway da rede Docker do Coolify nas portas 80 e 443. A rota HTTPS por Host atende o tráfego do Cloudflare com o certificado `career-edge` do cert-manager e valida o certificado do Coolify com SNI `career.0x-ai.com` antes de encaminhar. [Configuração de domínios no Coolify](https://coolify.io/docs/core/networking/domains)
2. Use o recurso dedicado **Esfinge do Plantão**. Para recriá-lo, escolha o repositório `alvaropaco/sphinx-recruiter`, branch `main`, build pack Docker Compose e arquivo `/compose.yaml`.
3. Mapeie somente o serviço `web` para `https://career.0x-ai.com:3017` em **Domains**. O sufixo é a porta interna do serviço. A URL externa usa a porta HTTPS padrão. O serviço `db` fica na rede interna `data`, com volume persistente `interview_data`. [Docker Compose no Coolify](https://coolify.io/docs/docs/applications/builds/docker-compose)
4. Em **Environment Variables**, defina `APP_URL=https://career.0x-ai.com`, `PROVIDER_MODE=live`, as três credenciais locais descritas acima e `OPENAI_API_KEY`, `ELEVENLABS_API_KEY` e `ELEVENLABS_VOICE_ID`. Use a configuração de variáveis de execução do Coolify. O Compose constrói a URL interna do banco. Os modelos e a voz separada da reunião podem ser configurados com as variáveis em `.env.example`.
5. Faça o deploy. O contêiner web aplica as migrações antes de iniciar. Confirme que [o health check](https://career.0x-ai.com/api/health) retorna HTTP 200, que a URL redireciona de HTTP para HTTPS e que o painel pede login.
6. Crie um convite fictício no painel. Abra o QR em um celular, permita o microfone e complete as três etapas com voz real. Confira as transcrições, a referência da terceira pergunta à resposta anterior e os trechos de evidência no painel.

As chamadas usam o endpoint Responses com Structured Outputs da OpenAI e os endpoints de síntese e transcrição da ElevenLabs. `ELEVENLABS_ZERO_RETENTION=true` solicita zero retenção em contas cujos planos permitem essa configuração. O descarte no banco da aplicação é independente da retenção do provedor. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [ElevenLabs TTS](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) · [ElevenLabs STT](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)

## Comportamento operacional

- Cada convite pode ter validade definida ou não expirar e se vincula ao navegador no primeiro início. O candidato informa seu e-mail para contato. O fragmento da URL guarda o token e o servidor armazena seu hash. O valor recuperável para compartilhar fica criptografado até a sessão começar. Preservar o cookie e a URL permite retomar no mesmo navegador.
- O banco tem dez cenários iniciais. O perfil profissional influencia a ordem de seleção. Cada cenário tem fatos e uma decisão central fixos. A aplicação serializa a reserva no PostgreSQL, aplica chaves únicas e compara trigramas para rejeitar redações muito parecidas. A autoria dos fatos fica no banco de cenários. O modelo pode reescrever as instruções e selecionar um trecho literal da resposta como referência para a terceira pergunta.
- O prazo é de 90 segundos a partir do fim da sequência de áudio. O cliente para a captura no prazo e usa até 25 segundos adicionais para entregar dados já capturados durante uma interrupção de conexão. O servidor conclui a etapa com os dados recebidos quando termina essa janela. A retomada e o replay preservam o prazo original.
- O navegador envia blocos de áudio durante a etapa e mantém os blocos pendentes em IndexedDB quando disponível. A ElevenLabs recebe a gravação por turno após o envio ou o vencimento. O banco descarta cada trecho bruto depois que seu texto é gravado. Falhas de processamento são tentadas novamente. O painel permite reprocessar uma sessão que esgotou as tentativas automáticas.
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

O teste decodifica o QR do painel, roda a entrevista em Chromium com viewport móvel e microfone simulado, aguarda um prazo real, testa reservas simultâneas e reinicia o servidor antes de consultar os resultados persistidos. O workflow de verificação executa o mesmo fluxo com um banco descartável.

### Sala de voz

Em produção, configure `ELEVENLABS_AGENT_ID` para habilitar a sala de voz em tempo real. O agente deve exigir autenticação por URL assinada, permitir sobrescrever apenas a primeira mensagem e o texto do prompt e estar configurado com `record_voice=false`. A aplicação obtém a URL assinada no servidor. O áudio flui entre o navegador e a ElevenLabs, enquanto os trechos transcritos são enviados à aplicação e persistidos com identificação de evento para evitar duplicatas.

O servidor inicia o prazo quando a primeira mensagem termina. Na segunda etapa, o candidato lê e escreve no painel. A sala continua disponível para esclarecimentos. O candidato pode dizer “terminei”, “concluí” ou “finalizei” para enviar uma resposta oral. Também pode usar o botão de conclusão. A terceira etapa é gerada a partir de uma resposta anterior. Em caso de reconexão, o prazo já iniciado é preservado.

Quando a sala de voz está habilitada, a transcrição é tratada como dado da entrevista e a gravação de voz no agente deve estar desativada. A configuração de retenção de transcrições no provedor deve seguir a política da organização.
