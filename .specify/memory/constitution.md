<!--
Sync Impact Report
- Version change: unratified scaffold → 1.0.0
- Added principles: Configuração white-label; Isolamento por organização;
  Privacidade e controle dos dados; Avaliação com revisão humana;
  Continuidade da entrevista e compatibilidade.
- Added sections: Limites técnicos e operacionais; Desenvolvimento e verificação.
- Removed sections: none.
- Deferred placeholders: none.
-->

# Sphinx Recruiter — Constituição

## Princípios fundamentais

### I. Configuração white-label

A plataforma DEVE oferecer uma base de código comum para todas as organizações.
Nome, identidade visual, textos, avatar e voz, quando configuráveis, DEVEM vir de
configuração validada da organização e ter padrões documentados. O 0xAI Career
vetting system é a referência inicial de marca e comportamento. As regras de
entrevista DEVEM funcionar independentemente da marca. A plataforma DEVE preservar
a configuração da vaga e os critérios aplicáveis a cada avaliação para que o
resultado possa ser revisado após alterações de configuração.

### II. Isolamento por organização

O servidor DEVE resolver a organização por dados confiáveis do acesso, como o
vínculo de uma sessão autenticada ou de um convite público válido. Consultas,
alterações, arquivos, tarefas em segundo plano e caches que tratem dados de uma
organização DEVEM aplicar esse contexto. O painel DEVE verificar permissões no
servidor para cada operação e negar acesso quando faltar contexto ou autorização.
Um convite reutilizável por link ou QR concede acesso à entrevista da vaga
correspondente. Cada candidato DEVE receber uma sessão própria, isolada das
sessões de outros candidatos e dos dados administrativos.

### III. Privacidade e controle dos dados

Antes de solicitar acesso ao microfone, a sala DEVE explicar a finalidade da
captura, o processamento por IA e a gravação das respostas. A coleta DEVE se limitar
aos dados necessários para a seleção e o contato. E-mails, respostas, áudio e
transcrições DEVEM ter acesso restrito aos papéis autorizados. A organização DEVE
ter uma política de retenção e exclusão que cubra as cópias da aplicação e o
processamento por provedores. Diagnósticos e telemetria DEVEM usar identificadores
operacionais e códigos de erro, com dados pessoais, credenciais e conteúdo da
entrevista excluídos dos logs.

### IV. Avaliação com revisão humana

As perguntas profissionais e a avaliação DEVEM usar a descrição da vaga e critérios
relacionados às competências avaliadas. Enigmas DEVEM ter um objetivo de avaliação
definido, como raciocínio lógico. Cada avaliação sugerida DEVE citar evidências da
resposta e sinalizar material ausente ou insuficiente. A análise DEVE se ater ao
conteúdo das respostas e às competências publicadas para a vaga. O painel DEVE
identificar a avaliação gerada pela IA e reservar a decisão de seleção a uma
pessoa autorizada.

### V. Continuidade da entrevista e compatibilidade

A sala DEVE manter a conversa por voz em tempo real e explicar o estado da sessão,
do microfone e do cronômetro. O fluxo atual de cinco etapas, com um enigma lógico
e 90 segundos para cada resposta, é a referência inicial do produto. O servidor
DEVE confirmar a persistência da resposta antes de avançar. Retomadas e novas
tentativas de envio DEVEM preservar a resposta já recebida, o prazo vigente e a
etapa correta, sem gerar duplicatas. Migrações DEVEM preservar convites válidos,
entrevistas em andamento e resultados históricos, inclusive os fluxos legados.

## Limites técnicos e operacionais

- Reutilizar a arquitetura atual de Next.js, TypeScript e PostgreSQL. O plano DEVE
  justificar novas dependências e avaliar a operação no deploy existente.
- Manter os segredos no servidor. A integração com provedores de voz e IA DEVE
  entregar ao navegador apenas a configuração pública e credenciais de sessão
  com escopo limitado. Em desenvolvimento e CI, o caminho de verificação DEVE aceitar
  provedores simulados e dados fictícios.
- Alterações de armazenamento ou de contratos DEVEM documentar a transição dos
  dados atuais e como recuperar o serviço se a migração falhar.

## Desenvolvimento e verificação

1. Especificar mudanças de produto no Spec Kit com histórias testáveis e critérios
   de aceite observáveis. Identificar os efeitos sobre organizações, candidatos,
   dados de entrevista e fluxos existentes. A especificação DEVE listar os testes
   exigidos pelos riscos da mudança.
2. No plano, preencher `Constitution Check` com os princípios aplicáveis e como
   cada um será verificado. Transformar as verificações aplicáveis em tarefas.
3. Quando uma mudança afetar o isolamento, testar duas organizações com marcas,
   convites e sessões próprios, cobrindo permissões de acesso e tentativas de
   leitura e escrita cruzadas. Quando afetar a sala, verificar as etapas do fluxo
   tocado, retomada após falha e recuperação da gravação e da resposta no painel.
4. Registrar na revisão as verificações executadas. Para mudanças na aplicação,
   executar `npm test`, `npm run build` e o teste de integração quando o fluxo
   alterado depender do navegador, do banco ou dos provedores.

## Governança

Esta constituição orienta especificações, planos, tarefas e revisões do projeto.
Uma alteração DEVE registrar o motivo, os princípios afetados e o impacto sobre
especificações em aberto e clientes existentes. A manutenção do projeto DEVE
aprovar a alteração no Git e registrar a versão e a data. Use MAJOR para remoções
ou mudanças incompatíveis, MINOR para novos princípios ou ampliações e PATCH para
esclarecimentos sem mudança de regra. A revisão de cada mudança de produto DEVE
confirmar o cumprimento dos princípios aplicáveis antes da integração.

**Version**: 1.0.0 | **Ratified**: 2026-12-01 | **Last Amended**: 2026-12-01
