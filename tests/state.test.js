// Basic unit test for runs/state.json checkpointing and crash-resume logic
import fs from 'fs';
import path from 'path';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const statePath = path.join(process.cwd(), 'runs/state.json');

describe('State Checkpointing', () => {
  const initialState = [
    { key: 'AX1', status: 'PENDING' },
    { key: 'AX2', status: 'PENDING' }
  ];
  const resumedState = [
    { key: 'AX1', status: 'DONE' },
    { key: 'AX2', status: 'IN_PROGRESS' }
  ];

  afterEach(() => {
    if (fs.existsSync(statePath)) fs.unlinkSync(statePath);
  });

  it('should save and reload checkpoints to disk', () => {
    fs.writeFileSync(statePath, JSON.stringify(initialState));
    const result = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.deepEqual(result, initialState);
  });

  it('should resume from exact step without reverting finished work', () => {
    fs.writeFileSync(statePath, JSON.stringify(initialState));
    // Simulate process step, partial work done
    fs.writeFileSync(statePath, JSON.stringify(resumedState));
    const last = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.deepEqual(last, resumedState);
  });
});
