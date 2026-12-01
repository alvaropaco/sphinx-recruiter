export type Choice = { id: string; name: string };
export type Choices = { avatars: Choice[]; voices: Choice[] };
export type ApiBody = Record<string,unknown>;

export async function workspaceRequest<T>(path: string, input?: ApiBody): Promise<T> {
  const response = await fetch('/api/admin/' + path, input ? {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(input),
  } : { cache:'no-store' });
  const result = await response.json();
  if (!response.ok) {
    const mapped: Record<string,string> = {
      versao_desatualizada:'Este rascunho mudou. Reabra a versão mais recente.',
      avatar_indisponivel:'O avatar selecionado não está disponível nesta empresa.',
      voz_indisponivel:'A voz selecionada não está disponível nesta empresa.',
      contraste:'Escolha um fundo escuro e um destaque com contraste suficiente.',
      enigma_indisponivel:'Selecione um enigma disponível.',
      permissao:'Sua conta não tem acesso a esta ação.',
    };
    const details = result.fields?.map((issue: {path:string;message:string}) => [issue.path,issue.message].filter(Boolean).join(' · ')).join('\n');
    throw new Error(details || mapped[result.error] || 'Não foi possível concluir esta ação.');
  }
  return result;
}
