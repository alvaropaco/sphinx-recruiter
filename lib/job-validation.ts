// The written exercise must be an instruction, never a proposed answer.
export function isSlackInstruction(value: string) {
  return /(responda|escreva|redija|elabore|formule|como.{0,35}respond|qual.{0,35}resposta)/i.test(value)
    && !/\b(?:thank you|we(?:'re| are| will| would)|i(?:'m| am| will| would)|please accept|my apologies|dear customer)\b/i.test(value);
}

export function hasAssessmentEvidence(
  criterion: string,
  finding: { turn: string | null; evidence: string; score: number | null } | undefined,
  turns: { id: string; criteria: string[]; response: string }[],
) {
  return !!finding && finding.score !== null && !!finding.evidence.trim() && turns.some(turn =>
    turn.id === finding.turn && turn.criteria.includes(criterion) && turn.response.includes(finding.evidence));
}
