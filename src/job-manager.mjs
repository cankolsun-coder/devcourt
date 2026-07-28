import { randomUUID } from 'node:crypto';

export class JobManager {
  constructor({ store, maximumEvents = 160 } = {}) {
    this.store = store;
    this.maximumEvents = maximumEvents;
    this.controllers = new Map();
    this.listeners = new Map();
    this.promises = new Map();
  }

  async initialize() {
    const jobs = await this.store.readAll();
    for (const job of jobs.filter((item) => ['queued', 'running', 'cancelling'].includes(item.status))) {
      await this.store.save({
        ...job,
        status: 'interrupted',
        completedAt: new Date().toISOString(),
        error: 'DevCourt restarted before this job completed.',
        events: appendEvent(job.events, event('system', 'interrupted', 'Uygulama yeniden başladığı için iş kesildi.', job.progress ?? 0), this.maximumEvents)
      });
    }
  }

  async create(input = {}) {
    const now = new Date().toISOString();
    const job = {
      id: input.id ?? `JOB-${randomUUID()}`,
      type: required(input.type, 'job.type'),
      label: String(input.label ?? input.type).slice(0, 160),
      projectId: input.projectId ?? null,
      projectName: input.projectName ?? null,
      branch: input.branch ?? null,
      caseId: input.caseId ?? null,
      providerPreference: input.providerPreference ?? 'auto',
      provider: null,
      model: null,
      routingDecision: null,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      elapsedMs: 0,
      cancellable: true,
      cancelRequested: false,
      events: [event('system', 'queued', 'İş kuyruğa alındı.', 0)],
      metrics: {},
      result: null,
      resultRef: null,
      error: null,
      metadata: sanitizeObject(input.metadata)
    };
    return this.store.save(job);
  }

  async start(jobId, executor) {
    if (this.promises.has(jobId)) throw new Error('Job is already running');
    const controller = new AbortController();
    this.controllers.set(jobId, controller);
    const promise = this.#execute(jobId, executor, controller);
    this.promises.set(jobId, promise);
    promise.finally(() => {
      this.promises.delete(jobId);
      this.controllers.delete(jobId);
    }).catch(() => undefined);
    return this.get(jobId);
  }

  async createAndStart(input, executor) {
    const job = await this.create(input);
    await this.start(job.id, executor);
    return this.get(job.id);
  }

  async get(jobId) { return this.store.get(jobId); }

  async update(jobId, patch) { return this.#patch(jobId, patch, { mergeEvents: true }); }

  async list({ projectId = null, type = null, status = null, limit = 100 } = {}) {
    const items = await this.store.readAll();
    return items
      .filter((item) => (!projectId || item.projectId === projectId) && (!type || item.type === type) && (!status || item.status === status))
      .slice(-Math.max(1, Math.min(500, Number(limit) || 100)))
      .reverse();
  }

  async cancel(jobId) {
    const job = await this.get(jobId);
    if (!job) throw new Error('Job not found');
    if (!['queued', 'running'].includes(job.status)) return job;
    this.controllers.get(jobId)?.abort(new Error('Cancelled by user'));
    return this.#patch(jobId, {
      status: 'cancelling',
      cancelRequested: true,
      events: appendEvent(job.events, event('human', 'cancel_requested', 'İptal istendi; güvenli durma noktası bekleniyor.', job.progress), this.maximumEvents)
    });
  }

  subscribe(jobId, listener) {
    const set = this.listeners.get(jobId) ?? new Set();
    set.add(listener);
    this.listeners.set(jobId, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(jobId);
    };
  }

  async #execute(jobId, executor, controller) {
    const started = Date.now();
    await this.#patch(jobId, {
      status: 'running',
      stage: 'starting',
      startedAt: new Date().toISOString(),
      progress: 1,
      events: [event('orchestrator', 'starting', 'İş başlatıldı.', 1)]
    }, { mergeEvents: true });

    const context = {
      jobId,
      signal: controller.signal,
      stage: async (stageName, message, progress, data = null) => {
        const current = await this.get(jobId);
        if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Job cancelled');
        const nextProgress = Math.max(current?.progress ?? 0, Math.min(99, Math.round(Number(progress) || 0)));
        return this.#patch(jobId, {
          stage: stageName,
          progress: nextProgress,
          elapsedMs: Date.now() - started,
          events: appendEvent(current?.events, event('orchestrator', stageName, message, nextProgress, data), this.maximumEvents)
        });
      },
      log: async (level, message, data = null) => {
        const current = await this.get(jobId);
        return this.#patch(jobId, {
          elapsedMs: Date.now() - started,
          events: appendEvent(current?.events, event(level, 'log', message, current?.progress ?? 0, data), this.maximumEvents)
        });
      },
      setProvider: async ({ provider, model, routingDecision }) => this.#patch(jobId, { provider, model, routingDecision: sanitizeObject(routingDecision) }),
      metric: async (name, value) => {
        const current = await this.get(jobId);
        return this.#patch(jobId, { metrics: { ...(current?.metrics ?? {}), [name]: value } });
      },
      setResultRef: async (resultRef) => this.#patch(jobId, { resultRef })
    };

    try {
      const result = await executor(context);
      const current = await this.get(jobId);
      if (result?.__jobStatus === 'waiting_human') {
        return await this.#patch(jobId, {
          status: 'waiting_human',
          stage: 'human_approval',
          progress: Math.max(current?.progress ?? 0, 96),
          elapsedMs: Date.now() - started,
          result: sanitizeObject(result),
          cancellable: false,
          events: appendEvent(current?.events, event('orchestrator', 'human_approval', 'İnsan onayı bekleniyor.', Math.max(current?.progress ?? 0, 96), result), this.maximumEvents)
        });
      }
      return await this.#patch(jobId, {
        status: 'completed',
        stage: 'completed',
        progress: 100,
        completedAt: new Date().toISOString(),
        elapsedMs: Date.now() - started,
        result: sanitizeObject(result),
        cancellable: false,
        events: appendEvent(current?.events, event('orchestrator', 'completed', 'İş başarıyla tamamlandı.', 100), this.maximumEvents)
      });
    } catch (error) {
      const cancelled = controller.signal.aborted;
      const current = await this.get(jobId);
      return await this.#patch(jobId, {
        status: cancelled ? 'cancelled' : 'failed',
        stage: cancelled ? 'cancelled' : 'failed',
        completedAt: new Date().toISOString(),
        elapsedMs: Date.now() - started,
        error: String(cancelled ? controller.signal.reason?.message ?? 'Cancelled by user' : error?.message ?? error).slice(0, 4_000),
        cancellable: false,
        events: appendEvent(current?.events, event('error', cancelled ? 'cancelled' : 'failed', cancelled ? 'İş kullanıcı tarafından iptal edildi.' : `İş başarısız: ${error?.message ?? error}`, current?.progress ?? 0), this.maximumEvents)
      });
    }
  }

  async #patch(jobId, patch, { mergeEvents = false } = {}) {
    const current = await this.get(jobId);
    if (!current) throw new Error('Job not found');
    const next = {
      ...current,
      ...patch,
      ...(mergeEvents ? { events: appendEvent(current.events, patch.events?.[0], this.maximumEvents) } : {}),
      updatedAt: new Date().toISOString()
    };
    const saved = await this.store.save(next);
    this.#notify(saved);
    return saved;
  }

  #notify(job) {
    for (const listener of this.listeners.get(job.id) ?? []) {
      try { listener(job); } catch {}
    }
  }
}

function event(actor, stage, message, progress, data = null) {
  return { id: randomUUID(), at: new Date().toISOString(), actor, stage, message: String(message ?? '').slice(0, 2_000), progress: Math.max(0, Math.min(100, Number(progress) || 0)), data: sanitizeObject(data) };
}
function appendEvent(events, next, max) { return [...(Array.isArray(events) ? events : []), ...(next ? [next] : [])].slice(-max); }
function required(value, label) { if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} is required`); return value.trim(); }
function sanitizeObject(value) {
  if (value === null || value === undefined) return value ?? null;
  try { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item)); }
  catch { return { text: String(value) }; }
}
