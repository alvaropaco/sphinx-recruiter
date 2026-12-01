import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarios, rankedScenarios } from '../lib/scenarios.ts';
import { sentenceCount } from '../lib/shared.ts';
import { riddles, getRiddle } from '../lib/riddles.ts';
import { hasAssessmentEvidence, isSlackInstruction } from '../lib/job-validation.ts';

test('enigmas lógicos têm identificadores únicos e gabaritos para revisão', () => {
  assert.ok(riddles.length >= 20);
  assert.equal(new Set(riddles.map(item => item.id)).size, riddles.length);
  assert.equal(new Set(riddles.map(item => item.question)).size, riddles.length);
  assert.ok(riddles.every(item => item.question.length > 20 && item.answer.length > 3));
  assert.match(getRiddle(77).answer, /[Dd]ez/);
  assert.match(getRiddle(78).answer, /[Ss]exta/);
});

test('o banco tem fatos, responsáveis e condições distintas', () => {
  assert.ok(scenarios.length >= 10);
  assert.equal(new Set(scenarios.map(item => JSON.stringify(item.facts))).size, scenarios.length);
  for (const scenario of scenarios) {
    assert.equal(scenario.facts.length, 4);
    assert.equal(scenario.messages.length, 2);
    assert.match(scenario.slack, /duas frases/i);
    assert.match(scenario.followup, /tarefa/i);
    assert.match(scenario.followup, /planilha/i);
    assert.match(scenario.followup, /antes de salvar/i);
  }
  assert.equal(rankedScenarios('logística')[0].id, 'label-reprint');
  assert.equal(rankedScenarios('experiência em pagamentos')[0].id, 'duplicate-charge');
});

test('a resposta em inglês é limitada a duas frases e trata abreviações', () => {
  assert.equal(sentenceCount(''), 0);
  assert.equal(sentenceCount('I will check the order. I will reply soon.'), 2);
  assert.equal(sentenceCount('I will check. Please wait. Thanks.'), 3);
});

test('o exercício escrito não oferece uma resposta pronta ao candidato', () => {
  assert.equal(isSlackInstruction('Thank you for your patience. We are investigating the delay.'), false);
  assert.equal(isSlackInstruction('Responda ao cliente: I will check and update you.'), false);
  assert.equal(isSlackInstruction('Escreva uma resposta ao cliente sobre o prazo em até duas frases.'), true);
});

test('assessment evidence must come from the submitted answer for that published criterion', () => {
  const turns = [{ id: 'turn', criteria: ['communication'], response: 'I would notify the team.' }];
  const evidence = { turn: 'turn', score: 1, evidence: 'notify the team' };
  assert.equal(hasAssessmentEvidence('communication', evidence, turns), true);
  assert.equal(hasAssessmentEvidence('communication', { ...evidence, evidence: 'invented excerpt' }, turns), false);
  assert.equal(hasAssessmentEvidence('communication', { ...evidence, turn: 'other' }, turns), false);
  assert.equal(hasAssessmentEvidence('technical', evidence, turns), false);
  assert.equal(hasAssessmentEvidence('communication', { ...evidence, score: null }, turns), false);
});
