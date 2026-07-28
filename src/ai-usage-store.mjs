import { randomUUID } from 'node:crypto';

export class AiUsageStore {
  constructor(entityStore) { this.store = entityStore; }

  async record(input) {
    const now = new Date().toISOString();
    return this.store.save({
      id: input.id ?? `AIU-${randomUUID()}`,
      projectId: input.projectId ?? null,
      caseId: input.caseId ?? null,
      jobId: input.jobId ?? null,
      mode: input.mode ?? 'advisory',
      provider: input.provider ?? 'unknown',
      model: input.model ?? null,
      status: input.status ?? 'completed',
      selectedReason: input.selectedReason ?? null,
      fallbackChain: Array.isArray(input.fallbackChain) ? input.fallbackChain : [],
      startedAt: input.startedAt ?? now,
      completedAt: input.completedAt ?? now,
      durationMs: number(input.durationMs),
      costUsd: money(input.costUsd),
      usage: normalizeUsage(input.usage),
      local: input.local === true,
      subscriptionMetered: input.subscriptionMetered === true,
      notes: typeof input.notes === 'string' ? input.notes.slice(0, 2_000) : null,
      metadata: input.metadata && typeof input.metadata === 'object' ? JSON.parse(JSON.stringify(input.metadata)) : {},
      taskProfile: input.taskProfile && typeof input.taskProfile === 'object' ? JSON.parse(JSON.stringify(input.taskProfile)) : null
    });
  }

  async list({ projectId = null, provider = null, limit = 200 } = {}) {
    const entries = await this.store.readAll();
    return entries
      .filter((item) => (!projectId || item.projectId === projectId) && (!provider || item.provider === provider))
      .slice(-Math.max(1, Math.min(2_000, Number(limit) || 200)))
      .reverse();
  }

  async summary({ projectId = null, now = new Date() } = {}) {
    const entries = (await this.store.readAll()).filter((item) => !projectId || item.projectId === projectId);
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const aggregate = (items) => items.reduce((acc, item) => {
      acc.runs += 1;
      acc.costUsd += Number(item.costUsd) || 0;
      acc.promptTokens += Number(item.usage?.promptTokens) || 0;
      acc.outputTokens += Number(item.usage?.outputTokens) || 0;
      acc.totalTokens += Number(item.usage?.totalTokens) || 0;
      acc.durationMs += Number(item.durationMs) || 0;
      return acc;
    }, { runs: 0, costUsd: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, durationMs: 0 });
    const todayEntries = entries.filter((item) => new Date(item.startedAt) >= dayStart);
    const monthEntries = entries.filter((item) => new Date(item.startedAt) >= monthStart);
    return {
      allTime: roundAggregate(aggregate(entries)),
      today: roundAggregate(aggregate(todayEntries)),
      month: roundAggregate(aggregate(monthEntries)),
      byProvider: aggregateByProvider(entries, aggregate),
      todayByProvider: aggregateByProvider(todayEntries, aggregate),
      monthByProvider: aggregateByProvider(monthEntries, aggregate),
      costEfficiency: costEfficiency(entries),
      latest: entries.slice(-20).reverse()
    };
  }
}

function normalizeUsage(value = {}) {
  const promptTokens = number(value.promptTokens ?? value.inputTokens);
  const outputTokens = number(value.outputTokens);
  return { promptTokens, outputTokens, totalTokens: number(value.totalTokens) || promptTokens + outputTokens };
}
function roundAggregate(value) { return { ...value, costUsd: Math.round(value.costUsd * 1_000_000) / 1_000_000 }; }
function round(value) { return Math.round(Number(value || 0) * 1_000_000) / 1_000_000; }
function number(value) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; }
function money(value) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1_000_000) / 1_000_000 : 0; }

function costEfficiency(entries) {
  return Object.fromEntries([...groupEntries(entries).entries()].map(([provider, items]) => {
    const tokens = items.reduce((sum, item) => sum + Number(item.usage?.totalTokens || 0), 0);
    const cost = items.reduce((sum, item) => sum + Number(item.costUsd || 0), 0);
    return [provider, { runs: items.length, totalTokens: tokens, costUsd: round(cost), costPer1kTokens: tokens ? round((cost / tokens) * 1000) : 0, local: items.every((item) => item.local) }];
  }));
}
function groupEntries(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.provider)) groups.set(entry.provider, []);
    groups.get(entry.provider).push(entry);
  }
  return groups;
}
function aggregateByProvider(entries, aggregate) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.provider)) groups.set(entry.provider, []);
    groups.get(entry.provider).push(entry);
  }
  return Object.fromEntries([...groups.entries()].map(([provider, items]) => [provider, roundAggregate(aggregate(items))]));
}
