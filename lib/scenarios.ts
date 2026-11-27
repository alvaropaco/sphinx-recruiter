export type Scenario = {
  id: string;
  tags: string[];
  facts: [issue: string, confirmation: string, owner: string, escalation: string];
  meeting: string;
  messages: [string, string];
  opening: string;
  slack: string;
  anchor: string;
  change: string;
  followup: string;
};

export const scenarios: Scenario[] = [
  {
    id: 'duplicate-charge', tags: ['financeiro', 'pagamentos', 'finance', 'billing'],
    facts: ['cartão com débito liquidado em duplicidade', 'operadora confirma segunda captura', 'gestor autoriza estorno', 'escalonar imediatamente'],
    meeting: 'The processor confirmed the same card payment settled twice. The customer is still on the call. Only your manager can authorize a refund, and we need that authorization before the customer leaves.',
    messages: ['I see a pending authorization. I’ll wait for it to clear.', 'Both charges have now settled. Can you confirm what you’re doing about the duplicate?'],
    opening: 'Você está acompanhando uma ligação sobre uma cobrança. Com base no que ouviu, acionaria a liderança agora ou acompanharia pelo fluxo normal? Diga em voz alta o alerta ou registro que enviaria.',
    slack: 'Compare o relato inicial sobre a cobrança com a confirmação mais recente. Escreva em inglês, em até duas frases, a resposta que enviaria ao cliente agora.',
    anchor: 'A segunda cobrança aparecia como liquidada.',
    change: 'A operadora corrigiu o extrato: a segunda captura já foi revertida e o comprovante ainda não chegou.',
    followup: 'Explique em voz alta como usaria IA para corrigir a tarefa e a planilha, conferir o estorno e resolver a dúvida sobre o comprovante antes de salvar.',
  },
  {
    id: 'label-reprint', tags: ['logística', 'operações', 'logistics', 'estoque'],
    facts: ['etiqueta manchada de caixa isolada', 'armazém confirma reimpressão antes da coleta', 'supervisor do armazém pode liberar', 'escalonar só se a coleta for perdida'],
    meeting: 'One parcel has a smudged label. Our warehouse supervisor has already arranged a reprint before pickup, so there is no action for your lead. Please involve them only if we miss the carrier pickup.',
    messages: ['The parcel label is unreadable. Is the pickup in danger?', 'The supervisor confirmed the replacement label will be ready before pickup. Can you update me after the scan?'],
    opening: 'Depois de ouvir o armazém sobre o pacote, diga se chamaria a liderança e formule, em voz alta, a mensagem que deixaria para quem deve acompanhar a coleta.',
    slack: 'Considere o que a segunda mensagem esclarece sobre a etiqueta. Em até duas frases em inglês, responda ao cliente e indique qual atualização ele pode esperar.',
    anchor: 'O armazém esperava reetiquetar a caixa antes da coleta.',
    change: 'O motorista saiu antes da leitura da nova etiqueta; a transportadora ainda não confirmou vaga na próxima rota.',
    followup: 'Descreva como pediria ajuda à IA para registrar a coleta perdida na planilha e na tarefa, que fonte checaria e com quem confirmaria o próximo horário antes de salvar.',
  },
  {
    id: 'caption-review', tags: ['eventos', 'event', 'conteúdo', 'marketing'],
    facts: ['legenda errada no ensaio privado', 'transmissão pública ainda por aprovar', 'produção pode corrigir', 'escalonar se legenda pública for publicada'],
    meeting: 'The incorrect caption appeared only in the private rehearsal. The producer can replace it this afternoon. Please keep this with production unless the same caption goes live publicly.',
    messages: ['Someone reported an incorrect caption on the preview.', 'It was in the private rehearsal only. Production is working on a corrected file. Can you confirm the next check?'],
    opening: 'Após ouvir a equipe do evento, explique se interromperia a liderança e diga qual alerta ou atualização você encaminharia sobre a legenda.',
    slack: 'O segundo aviso localiza onde apareceu a legenda. Responda em inglês ao cliente em até duas frases, indicando o que será acompanhado.',
    anchor: 'O erro de legenda estava limitado ao ensaio.',
    change: 'A página pública começou a reproduzir a versão do ensaio e existe uma segunda gravação sem identificação.',
    followup: 'Diga como instruiria a IA a atualizar o registro da publicação na tarefa e na planilha, como validaria a versão correta e a quem pediria a informação que falta antes de salvar.',
  },
  {
    id: 'renewal-authority', tags: ['vendas', 'sales', 'comercial', 'contrato'],
    facts: ['cliente exige desconto fora da alçada', 'vencimento contratual hoje confirmado', 'diretoria comercial decide exceção', 'escalonar antes do fechamento'],
    meeting: 'Our renewal expires today. We can sign if you approve the exception to your standard discount. Your director is the only person who can approve it, and our signing window closes this afternoon.',
    messages: ['We are considering a renewal at the current rate.', 'We can sign today, but only with the larger discount. Can you confirm who can approve the exception?'],
    opening: 'A partir do pedido ouvido na renovação, diga em voz alta se envolveria a liderança comercial e como encaminharia a decisão pendente.',
    slack: 'O cliente mudou a condição para renovar. Digite a resposta em inglês que enviaria, em até duas frases, diante do novo pedido.',
    anchor: 'O desconto fora da alçada condicionava a renovação de hoje.',
    change: 'O cliente aceitou o preço atual, mas a pessoa autorizada a assinar está indisponível e a validade da proposta é incerta.',
    followup: 'Em voz alta, explique como usaria IA para revisar a negociação na tarefa e na planilha, o que confrontaria com o contrato e como confirmaria a validade antes de salvar.',
  },
  {
    id: 'building-access', tags: ['facilities', 'recepção', 'office', 'administrativo'],
    facts: ['visitantes sem autorização de entrada', 'recepção confirma que a lista foi bloqueada', 'gestor aprova autorização extraordinária', 'escalonar agora para evitar cancelamento'],
    meeting: 'The front desk confirmed that the visitor list is locked. The delegation has arrived for our only meeting slot. Your lead must authorize a one-time entry before security can let them in.',
    messages: ['Two visitors say their names are missing from the list.', 'Security has locked the list and the delegation is waiting downstairs. Can someone authorize a one-time entry now?'],
    opening: 'Você ouviu a recepção sobre uma visita. Diga se acionaria quem tem autoridade e fale o aviso que enviaria para resolver a entrada.',
    slack: 'Leia como a portaria atualizou o caso e escreva, em duas frases em inglês no máximo, o retorno que daria ao cliente sobre o acesso.',
    anchor: 'A lista estava bloqueada enquanto a delegação aguardava.',
    change: 'Um anfitrião apresentou uma aprovação, mas o nome nela diverge do documento exibido na portaria.',
    followup: 'Conte como a IA ajudaria a registrar a autorização na tarefa e na planilha sem inventar dados, como verificaria a divergência e com quem a resolveria antes de salvar.',
  },
  {
    id: 'translation-file', tags: ['tradução', 'translation', 'localização', 'editorial'],
    facts: ['arquivo de tradução veio com marcação', 'versão limpa está em revisão interna', 'editora responsável pode substituir', 'escalonar se versão incorreta for enviada à gráfica'],
    meeting: 'The translation file contains review markup, but it is still internal. The editor can replace it before the printer receives anything. Please call your lead only if a marked copy has already been sent to print.',
    messages: ['I found tracked changes in the translation file.', 'That copy is internal. The editor is checking the clean version before sending anything to the printer. Can you let us know when it’s ready?'],
    opening: 'Com base no áudio sobre o arquivo de tradução, diga se interromperia a liderança e formule o recado que passaria à equipe responsável.',
    slack: 'O segundo pedido esclarece o destino do arquivo marcado. Escreva até duas frases em inglês para informar o cliente sobre a revisão e o próximo retorno.',
    anchor: 'O arquivo com marcações permanecia interno.',
    change: 'A gráfica recebeu dois anexos com o mesmo nome e não informou qual colocou na fila.',
    followup: 'Explique como usaria IA para registrar o incidente na tarefa e na planilha, quais detalhes compararia nos anexos e como esclareceria o estado da fila antes de salvar.',
  },
  {
    id: 'supplier-hold', tags: ['compras', 'procurement', 'fornecedores', 'estoque'],
    facts: ['fornecedor bloqueou expedição prioritária', 'pagamento existe mas não foi conciliado', 'gestor pode confirmar exceção de liberação', 'escalonar antes do corte diário'],
    meeting: 'We have proof that the invoice was paid, but the supplier has not reconciled it and is holding the urgent order. Only your lead can authorize release against the receipt. The dispatch cutoff is in twenty minutes.',
    messages: ['The invoice still appears outstanding on our side.', 'We located your receipt, but the order is still on hold until your lead confirms release. Can you get that confirmation before dispatch closes?'],
    opening: 'A partir do que ouviu sobre o pedido retido, indique em voz alta quem precisa agir e faça o alerta ou registro que julgaria adequado.',
    slack: 'A segunda mensagem confirma a existência do comprovante. Redija, em inglês e em até duas frases, o que responderia sobre a ordem retida.',
    anchor: 'A ordem dependia da liberação com base no comprovante.',
    change: 'O fornecedor conciliou o pagamento, mas descobriu que a quantidade em estoque é menor que a do pedido.',
    followup: 'Relate como usaria IA para atualizar o status e a quantidade na tarefa e na planilha, conferir o saldo real e resolver a questão do restante antes de salvar.',
  },
  {
    id: 'training-room', tags: ['treinamento', 'training', 'educação', 'people'],
    facts: ['sala de treinamento trocada no mesmo prédio', 'capacidade e acessibilidade confirmadas', 'coordenação pode avisar inscritos', 'escalonar se acessibilidade não for garantida'],
    meeting: 'The training moved to another room in the same building. We confirmed it has enough seats and step-free access. The coordinator can notify everyone. Please involve your lead only if step-free access can no longer be guaranteed.',
    messages: ['We heard the training room is changing. Is access going to be a problem?', 'The coordinator confirmed the new room has enough seats and step-free access. Can you send the location to attendees?'],
    opening: 'Após ouvir a troca da sala, diga em voz alta se pediria a intervenção da liderança e que mensagem encaminharia para manter o treinamento em dia.',
    slack: 'A mensagem mais recente confirma as condições da nova sala. Responda ao cliente em até duas frases em inglês, cobrindo o próximo aviso aos inscritos.',
    anchor: 'A sala substituta tinha acesso sem degraus confirmado.',
    change: 'O elevador da rota acessível parou e a administração ainda não confirmou um caminho alternativo.',
    followup: 'Diga como a IA ajudaria a atualizar a tarefa e a planilha do treinamento, como verificaria a rota acessível e com quem resolveria a pendência antes de salvar.',
  },
  {
    id: 'scheduled-report', tags: ['dados', 'relatórios', 'data', 'analytics'],
    facts: ['prévia do relatório de vendas incompleta', 'fonte primária está atualizada', 'analista pode reexportar', 'escalonar se a diretoria recebeu o arquivo incompleto'],
    meeting: 'The sales report preview is missing one region, but the source dashboard is up to date. The analyst can export it again. Please call your lead only if the board already received the incomplete report.',
    messages: ['The report preview is missing one region.', 'The dashboard shows the region. A fresh export should fix the preview. Can you confirm before distribution?'],
    opening: 'Depois de ouvir o estado do relatório, diga se chamaria a liderança e fale o recado que passaria à pessoa que controla a distribuição.',
    slack: 'A atualização diferencia a prévia e a fonte dos dados. Em até duas frases em inglês, escreva o retorno que daria ao cliente antes da distribuição.',
    anchor: 'A ausência da região parecia restrita à prévia.',
    change: 'A agenda de envio disparou uma cópia antiga, mas o sistema não registra se os destinatários da diretoria receberam a mensagem.',
    followup: 'Descreva como a IA ajudaria a registrar o envio e a correção na tarefa e na planilha, que evidência validaria e como confirmaria a entrega antes de salvar.',
  },
  {
    id: 'trial-extension', tags: ['suporte', 'customer success', 'produto', 'support'],
    facts: ['cliente pede extensão excepcional de piloto', 'acesso termina durante a validação', 'dono do produto concede exceção', 'escalonar antes da expiração'],
    meeting: 'The pilot account expires while our team is still validating the product. We need an extension to finish the test. Your product lead is the only person who can grant an exception before access expires this evening.',
    messages: ['We still have two validation checks to run on the pilot.', 'Our access expires this evening, before we can finish. Can you tell us who can authorize more time?'],
    opening: 'Ouça o cliente sobre o piloto e diga, em voz alta, se chamaria a liderança de produto e como descreveria o pedido no alerta.',
    slack: 'O prazo do piloto ficou explícito na segunda mensagem. Responda ao cliente em até duas frases em inglês sobre a extensão e o próximo passo.',
    anchor: 'O piloto expiraria antes da validação.',
    change: 'O cliente terminou a validação, mas pediu acesso extra apenas para exportar evidências e a política de exportação está em revisão.',
    followup: 'Explique como usaria IA para refletir o novo pedido na tarefa e na planilha, como validaria a política e como resolveria a dúvida sobre exportação antes de salvar.',
  },
];

export function rankedScenarios(profile: string) {
  const lower = profile.toLocaleLowerCase('pt-BR');
  const score = (scenario: Scenario) => scenario.tags.filter(tag => lower.includes(tag)).length;
  return [...scenarios].sort((a, b) => score(b) - score(a));
}

export function getScenario(id: string | null) {
  const scenario = scenarios.find(item => item.id === id);
  if (!scenario) throw new Error('cenario_inexistente');
  return scenario;
}
