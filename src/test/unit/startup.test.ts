import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { decideStartupRestore } from '../../startup.ts';

suite('Startup restore', () => {
  test('restores in a workspace the user opened', () => {
    assert.deepEqual(decideStartupRestore(true, { isAgentManaged: false }), {
      restore: true,
    });
  });

  test('restores on VSCode versions without isAgentManaged', () => {
    assert.deepEqual(decideStartupRestore(true, {}), { restore: true });
  });

  test('skips an agent-managed workspace', () => {
    assert.deepEqual(decideStartupRestore(true, { isAgentManaged: true }), {
      restore: false,
      reason: 'agentManaged',
    });
  });

  test('skips when runOnStartup is off', () => {
    assert.deepEqual(decideStartupRestore(false, { isAgentManaged: false }), {
      restore: false,
      reason: 'disabled',
    });
    assert.deepEqual(decideStartupRestore(undefined, {}), {
      restore: false,
      reason: 'disabled',
    });
  });

  test('reports runOnStartup being off ahead of an agent-managed workspace', () => {
    assert.deepEqual(decideStartupRestore(false, { isAgentManaged: true }), {
      restore: false,
      reason: 'disabled',
    });
  });
});
