'use strict';
// Claude Code permission modes. In the VS Code extension, Shift+Tab in the input
// cycles default → acceptEdits → plan → auto (auto only when available).

const LABELS = { default: 'Manual', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass', dontAsk: "Don't ask" };

/** Number of Shift+Tab presses to get from `current` to `target`, or throw if unknown. */
function pressesBetween(cycle, current, target) {
  const from = cycle.indexOf(current);
  const to = cycle.indexOf(target);
  if (to < 0) throw new Error(`Mode "${target}" is not in modeCycle.`);
  if (from < 0) throw new Error('Current mode is not known yet. Send one message first.');
  return (to - from + cycle.length) % cycle.length;
}

module.exports = { LABELS, pressesBetween };
