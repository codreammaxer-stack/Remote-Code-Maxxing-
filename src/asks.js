'use strict';
// Approval requests and questions from Claude Code, shown on the phone and
// answered there. Turns a phone answer into the JSON a hook must print.

const PREVIEW = 1200;
const clip = (s, n = PREVIEW) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** What kind of prompt this is for the phone UI. */
function askKind(toolName) {
  if (toolName === 'AskUserQuestion') return 'question';
  if (toolName === 'ExitPlanMode') return 'plan';
  return 'permission';
}

/** Short human-readable view of a tool call. */
function describe(toolName, input = {}) {
  switch (toolName) {
    case 'Bash':
    case 'PowerShell':
      return { title: `Run a ${toolName === 'Bash' ? 'shell' : 'PowerShell'} command`, detail: clip(input.command || ''), note: input.description || '' };
    case 'Write':
      return { title: 'Create or overwrite a file', detail: input.file_path || '', note: clip(input.content || '', 400) };
    case 'Edit':
    case 'MultiEdit':
      return { title: 'Edit a file', detail: input.file_path || '', note: clip(input.new_string || '', 400) };
    case 'NotebookEdit':
      return { title: 'Edit a notebook', detail: input.notebook_path || '', note: '' };
    case 'WebFetch':
      return { title: 'Open a web page', detail: input.url || '', note: input.prompt || '' };
    case 'WebSearch':
      return { title: 'Search the web', detail: input.query || '', note: '' };
    case 'ExitPlanMode':
      return { title: 'Plan ready for review', detail: input.plan || '(plan text not provided)', note: input.planFilePath || '' };
    case 'AskUserQuestion':
      return { title: 'Claude has a question', detail: '', note: '' };
    default:
      return { title: `Use ${toolName}`, detail: clip(JSON.stringify(input, null, 2)), note: '' };
  }
}

/** A sentence to speak when the prompt arrives. */
function spokenPrompt(toolName, input = {}) {
  if (toolName === 'AskUserQuestion') {
    const qs = input.questions || [];
    return qs.length === 1 ? `Claude asks: ${qs[0].question}` : `Claude has ${qs.length} questions for you.`;
  }
  if (toolName === 'ExitPlanMode') return 'The plan is ready. Please review it on your phone.';
  return `Claude needs your approval to ${describe(toolName, input).title.toLowerCase()}.`;
}

/**
 * Hook output for a phone answer, or null to fall back to the normal dialog in VS Code.
 * answer: { action: 'allow' | 'allowAlways' | 'deny' | 'pc', message?, mode?, answers? }
 */
function hookOutput(event, toolName, input, suggestions, answer) {
  if (!answer || answer.action === 'pc') return null;

  if (event === 'PreToolUse') {
    // Only AskUserQuestion is routed through PreToolUse.
    if (answer.action === 'deny') {
      return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: answer.message || 'The user declined to answer.' } };
    }
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: { ...input, answers: answer.answers || {} },
      },
    };
  }

  if (answer.action === 'deny') {
    return {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: answer.message || 'The user denied this from their phone.' },
      },
    };
  }

  const decision = { behavior: 'allow' };
  if (toolName === 'ExitPlanMode') {
    decision.updatedInput = input; // required for tools that need user interaction
    if (answer.mode) decision.updatedPermissions = [{ type: 'setMode', mode: answer.mode, destination: 'session' }];
  } else if (answer.action === 'allowAlways' && Array.isArray(suggestions) && suggestions.length) {
    decision.updatedPermissions = suggestions;
  }
  return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
}

module.exports = { askKind, describe, spokenPrompt, hookOutput };
