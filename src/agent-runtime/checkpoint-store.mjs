import { randomUUID } from 'node:crypto';

export async function saveCheckpoint(store, execution, phase, state = {}, { label = null } = {}) {
  const checkpoint = {
    id: `CHK-${randomUUID()}`,
    executionId: execution.id,
    phase,
    label: label ?? phase,
    at: new Date().toISOString(),
    state: sanitize(state)
  };
  const next = { ...execution, checkpoints: [...(execution.checkpoints ?? []), checkpoint].slice(-100), updatedAt: checkpoint.at };
  await store.save(next);
  return checkpoint;
}

export function latestCheckpoint(execution, phase = null) {
  const list = Array.isArray(execution?.checkpoints) ? execution.checkpoints : [];
  return [...list].reverse().find((item) => !phase || item.phase === phase) ?? null;
}

function sanitize(value) {
  try { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item)); }
  catch { return { text: String(value) }; }
}
