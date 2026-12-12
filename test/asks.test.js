'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { askKind, describe, spokenPrompt, hookOutput } = require('../src/asks');
const { pressesBetween } = require('../src/modes');

const CYCLE = ['default', 'acceptEdits', 'plan', 'auto'];

test('Shift+Tab presses wrap around the mode cycle', () => {
  assert.strictEqual(pressesBetween(CYCLE, 'default', 'plan'), 2);
  assert.strictEqual(pressesBetween(CYCLE, 'auto', 'default'), 1);
  assert.strictEqual(pressesBetween(CYCLE, 'plan', 'acceptEdits'), 3);
  assert.strictEqual(pressesBetween(CYCLE, 'plan', 'plan'), 0);
  assert.throws(() => pressesBetween(CYCLE, '', 'plan'), /not known/);
  assert.throws(() => pressesBetween(CYCLE, 'default', 'bypassPermissions'), /not in modeCycle/);
});

test('classifies and describes tool calls', () => {
  assert.strictEqual(askKind('AskUserQuestion'), 'question');
  assert.strictEqual(askKind('ExitPlanMode'), 'plan');
  assert.strictEqual(askKind('Bash'), 'permission');
  assert.deepStrictEqual(describe('Bash', { command: 'npm test', description: 'Run tests' }), { title: 'Run a shell command', detail: 'npm test', note: 'Run tests' });
  assert.match(spokenPrompt('Bash', { command: 'x' }), /approval to run a shell command/);
  assert.strictEqual(spokenPrompt('AskUserQuestion', { questions: [{ question: 'Which one?' }] }), 'Claude asks: Which one?');
});

test('no answer or "answer on PC" falls back to the normal dialog', () => {
  assert.strictEqual(hookOutput('PermissionRequest', 'Bash', {}, [], null), null);
  assert.strictEqual(hookOutput('PermissionRequest', 'Bash', {}, [], { action: 'pc' }), null);
});

test('allow, always allow and deny for a normal tool', () => {
  const allow = hookOutput('PermissionRequest', 'Bash', { command: 'ls' }, [], { action: 'allow' });
  assert.deepStrictEqual(allow, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });

  const rule = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ls' }], behavior: 'allow', destination: 'localSettings' };
  const always = hookOutput('PermissionRequest', 'Bash', {}, [rule], { action: 'allowAlways' });
  assert.deepStrictEqual(always.hookSpecificOutput.decision.updatedPermissions, [rule]);

  const deny = hookOutput('PermissionRequest', 'Bash', {}, [], { action: 'deny', message: 'not now' });
  assert.deepStrictEqual(deny.hookSpecificOutput.decision, { behavior: 'deny', message: 'not now' });
});

test('plan approval echoes the input and switches mode', () => {
  const input = { plan: '# Plan' };
  const out = hookOutput('PermissionRequest', 'ExitPlanMode', input, [], { action: 'allow', mode: 'auto' });
  assert.deepStrictEqual(out.hookSpecificOutput.decision, {
    behavior: 'allow',
    updatedInput: input,
    updatedPermissions: [{ type: 'setMode', mode: 'auto', destination: 'session' }],
  });
});

test('question answers go into updatedInput.answers via PreToolUse', () => {
  const input = { questions: [{ question: 'Which?', options: [] }] };
  const out = hookOutput('PreToolUse', 'AskUserQuestion', input, undefined, { action: 'allow', answers: { 'Which?': 'A, B' } });
  assert.deepStrictEqual(out, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { ...input, answers: { 'Which?': 'A, B' } } },
  });
});
