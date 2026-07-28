import { randomUUID } from 'node:crypto';
import { getAutomationProfile } from './automation-profiles.mjs';

export class AutomationScheduler {
  constructor({ store, runStore = null, onDue, pollMs = 30_000, clock = () => new Date() }) {
    this.store = store; this.runStore = runStore; this.onDue = onDue; this.pollMs = pollMs; this.clock = clock; this.timer = null; this.running = new Set();
  }
  async list(projectId = null) { const items = await this.store.readAll(); return items.filter((item) => !projectId || item.projectId === projectId).sort((a, b) => String(a.nextRunAt ?? '9999').localeCompare(String(b.nextRunAt ?? '9999'))); }
  async listRuns(automationId = null, projectId = null) { if (!this.runStore) return []; const items = await this.runStore.readAll(); return items.filter((item) => (!automationId || item.automationId === automationId) && (!projectId || item.projectId === projectId)).slice().reverse(); }
  async create(input) {
    const schedule = normalizeAutomation({ ...input, id: input.id ?? `AUT-${randomUUID()}` });
    schedule.nextRunAt = calculateNext(schedule, this.clock());
    return this.store.save(schedule);
  }
  async update(id, patch) { const existing = await this.store.get(id); if (!existing) throw new Error('Automation not found'); const schedule = normalizeAutomation({ ...existing, ...patch, id, createdAt: existing.createdAt }); schedule.nextRunAt = calculateNext(schedule, this.clock()); return this.store.save(schedule); }
  async remove(id) { return this.store.remove(id); }
  start() { if (this.timer) return; this.timer = setInterval(() => void this.tick(), this.pollMs); this.timer.unref?.(); void this.tick(); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  async tick() {
    const now = this.clock(); const schedules = await this.list();
    for (const schedule of schedules) {
      if (!schedule.enabled || this.running.has(schedule.id) || !schedule.nextRunAt || new Date(schedule.nextRunAt) > now) continue;
      await this.execute(schedule, { trigger: 'schedule', now });
    }
  }
  async execute(schedule, { trigger = 'manual', now = this.clock() } = {}) {
    if (this.running.has(schedule.id)) throw new Error('Automation is already running');
    this.running.add(schedule.id);
    const execution = {
      id: `AUTRUN-${randomUUID()}`,
      automationId: schedule.id,
      projectId: schedule.projectId,
      profileId: schedule.profileId,
      ref: schedule.ref,
      trigger,
      status: 'running',
      startedAt: now.toISOString(),
      completedAt: null,
      result: null,
      error: null
    };
    if (this.runStore) await this.runStore.save(execution);
    try {
      const attempts = [];
      const maximumAttempts = Math.max(1, Number(schedule.execution?.retries ?? 0) + 1);
      let result = null;
      let lastError = null;
      for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
        const attemptStarted = new Date().toISOString();
        try {
          result = await withTimeout(this.onDue(schedule, { execution: { ...execution, attempt } }), Number(schedule.execution?.timeoutMinutes ?? 30) * 60_000);
          attempts.push({ attempt, status: 'completed', startedAt: attemptStarted, completedAt: new Date().toISOString() });
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          attempts.push({ attempt, status: 'failed', startedAt: attemptStarted, completedAt: new Date().toISOString(), error: String(error.message ?? error).slice(0, 1000) });
          if (attempt < maximumAttempts) await new Promise((resolve) => setTimeout(resolve, Math.min(2_000, 250 * attempt)));
        }
      }
      if (lastError) throw Object.assign(lastError, { attempts });
      const completed = { ...execution, status: 'completed', completedAt: new Date().toISOString(), result: safe(result), attempts };
      if (this.runStore) await this.runStore.save(completed);
      await this.store.save({ ...schedule, lastRunAt: now.toISOString(), lastRunStatus: 'completed', lastRunId: result?.id ?? completed.id, lastExecutionId: completed.id, lastError: null, nextRunAt: calculateNext(schedule, new Date(now.getTime() + 1000)) });
      return completed;
    } catch (error) {
      const failed = { ...execution, status: 'failed', completedAt: new Date().toISOString(), error: String(error.message ?? error).slice(0, 4000), attempts: error.attempts ?? [] };
      if (this.runStore) await this.runStore.save(failed);
      await this.store.save({ ...schedule, lastRunAt: now.toISOString(), lastRunStatus: 'failed', lastExecutionId: failed.id, lastError: failed.error, nextRunAt: calculateNext(schedule, new Date(now.getTime() + 60_000)) });
      throw error;
    } finally { this.running.delete(schedule.id); }
  }
}

export function normalizeAutomation(input) {
  const profile = getAutomationProfile(input.profileId || 'full-health');
  const cadence = ['manual','once','daily','weekly','monthly','interval'].includes(input.cadence) ? input.cadence : profile.defaults.cadence;
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time ?? '') ? input.time : profile.defaults.time;
  const startAt = validDate(input.startAt) ? new Date(input.startAt).toISOString() : null;
  const endAt = validDate(input.endAt) ? new Date(input.endAt).toISOString() : null;
  return {
    id: String(input.id),
    projectId: required(input.projectId, 'projectId'),
    name: String(input.name ?? profile.name).trim().slice(0, 120),
    description: String(input.description ?? profile.description).trim().slice(0, 1000),
    profileId: profile.id,
    category: profile.category,
    enabled: input.enabled !== false,
    cadence,
    time,
    weekdays: uniqueNumbers(input.weekdays, 0, 6, [bounded(input.weekday, 0, 6, 1)]),
    dayOfMonth: bounded(input.dayOfMonth, 1, 28, 1),
    intervalHours: bounded(input.intervalHours, 1, 720, 24),
    timezone: validTimeZone(input.timezone) ? input.timezone : 'Europe/Istanbul',
    startAt,
    endAt,
    ref: text(input.ref),
    targetBranch: text(input.targetBranch),
    scope: {
      skillIds: unique(input.skillIds?.length ? input.skillIds : profile.skillIds),
      domains: unique(input.domains?.length ? input.domains : profile.domains),
      includePaths: safePatterns(input.includePaths),
      excludePaths: safePatterns(input.excludePaths)
    },
    conditions: {
      minimumSeverity: ['low','medium','high','critical'].includes(input.minimumSeverity) ? input.minimumSeverity : profile.defaults.minimumSeverity,
      onlyNewFindings: input.onlyNewFindings === true,
      scoreDropThreshold: bounded(input.scoreDropThreshold, 0, 100, profile.defaults.scoreDropThreshold),
      changedFilesOnly: input.changedFilesOnly === true
    },
    actions: {
      runAudit: input.runAudit !== false,
      runAdvisory: input.runAdvisory === true || (input.runAdvisory === undefined && profile.defaults.runAdvisory),
      createCases: input.createCases !== false,
      sendN8n: input.sendN8n !== false,
      proposeFix: input.proposeFix === true,
      requireApproval: input.requireApproval !== false
    },
    ai: {
      providerPreference: text(input.providerPreference) || profile.defaults.providerPreference,
      maxCostUsd: money(input.maxCostUsd),
      allowCloud: input.allowCloud === true
    },
    execution: {
      timeoutMinutes: bounded(input.timeoutMinutes, 1, 720, 30),
      retries: bounded(input.retries, 0, 5, 1),
      concurrencyPolicy: ['skip','queue','replace'].includes(input.concurrencyPolicy) ? input.concurrencyPolicy : 'skip'
    },
    createdAt: input.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    nextRunAt: input.nextRunAt ?? null,
    lastRunAt: input.lastRunAt ?? null,
    lastRunStatus: input.lastRunStatus ?? null,
    lastRunId: input.lastRunId ?? null,
    lastExecutionId: input.lastExecutionId ?? null,
    lastError: input.lastError ?? null
  };
}

export function nextOccurrence(schedule, from = new Date()) {
  const next = calculateNext(normalizeAutomation(schedule), from);
  return next ? new Date(next) : null;
}

function calculateNext(schedule, from) {
  if (!schedule.enabled || schedule.cadence === 'manual') return null;
  if (schedule.endAt && new Date(schedule.endAt) <= from) return null;
  const effectiveFrom = schedule.startAt && new Date(schedule.startAt) > from ? new Date(new Date(schedule.startAt).getTime() - 1000) : from;
  let candidate;
  if (schedule.cadence === 'once') candidate = schedule.startAt ? new Date(schedule.startAt) : null;
  else if (schedule.cadence === 'interval') candidate = new Date(effectiveFrom.getTime() + schedule.intervalHours * 3_600_000);
  else {
    const parts = zonedParts(effectiveFrom, schedule.timezone); const [hour, minute] = schedule.time.split(':').map(Number);
    let days = 0;
    if (schedule.cadence === 'weekly') {
      const options = schedule.weekdays.map((weekday) => (weekday - parts.weekday + 7) % 7).sort((a, b) => a - b);
      days = options[0] ?? 0;
    }
    let targetDate = schedule.cadence === 'monthly'
      ? { year: parts.year, month: parts.month, day: schedule.dayOfMonth }
      : addCalendarDays(parts.year, parts.month, parts.day, days);
    candidate = zonedToUtc({ ...targetDate, hour, minute, second: 0 }, schedule.timezone);
    if (candidate <= effectiveFrom) {
      if (schedule.cadence === 'daily') targetDate = addCalendarDays(targetDate.year, targetDate.month, targetDate.day, 1);
      else if (schedule.cadence === 'weekly') {
        const currentIndex = schedule.weekdays.indexOf(targetDateWeekday(targetDate));
        const nextDay = schedule.weekdays[(currentIndex + 1) % schedule.weekdays.length];
        const add = currentIndex >= 0 && currentIndex < schedule.weekdays.length - 1 ? (nextDay - targetDateWeekday(targetDate) + 7) % 7 : 7 - ((targetDateWeekday(targetDate) - nextDay + 7) % 7);
        targetDate = addCalendarDays(targetDate.year, targetDate.month, targetDate.day, add || 7);
      } else if (schedule.cadence === 'monthly') targetDate = addCalendarMonths(targetDate.year, targetDate.month, schedule.dayOfMonth, 1);
      candidate = zonedToUtc({ ...targetDate, hour, minute, second: 0 }, schedule.timezone);
    }
  }
  if (!candidate || Number.isNaN(candidate.getTime())) return null;
  if (schedule.startAt && candidate < new Date(schedule.startAt)) return new Date(schedule.startAt).toISOString();
  if (schedule.endAt && candidate > new Date(schedule.endAt)) return null;
  return candidate.toISOString();
}

function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23', weekday:'short' });
  const map = Object.fromEntries(formatter.formatToParts(date).filter((item) => item.type !== 'literal').map((item) => [item.type, item.value]));
  return { year:Number(map.year), month:Number(map.month), day:Number(map.day), hour:Number(map.hour), minute:Number(map.minute), second:Number(map.second), weekday:{Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6}[map.weekday] };
}
function zonedToUtc(target, timeZone) { let guess = Date.UTC(target.year,target.month-1,target.day,target.hour,target.minute,target.second ?? 0); for (let i=0;i<3;i+=1) { const actual=zonedParts(new Date(guess),timeZone); const desired=Date.UTC(target.year,target.month-1,target.day,target.hour,target.minute,target.second ?? 0); const actualStamp=Date.UTC(actual.year,actual.month-1,actual.day,actual.hour,actual.minute,actual.second); guess += desired-actualStamp; } return new Date(guess); }
function addCalendarDays(year,month,day,days) { const d=new Date(Date.UTC(year,month-1,day+days)); return { year:d.getUTCFullYear(), month:d.getUTCMonth()+1, day:d.getUTCDate() }; }
function addCalendarMonths(year,month,day,months) { const d=new Date(Date.UTC(year,month-1+months,Math.min(day,28))); return { year:d.getUTCFullYear(), month:d.getUTCMonth()+1, day:d.getUTCDate() }; }
function targetDateWeekday(target) { return new Date(Date.UTC(target.year,target.month-1,target.day)).getUTCDay(); }
function validTimeZone(value) { try { new Intl.DateTimeFormat('en',{timeZone:value}).format(); return typeof value === 'string'; } catch { return false; } }
function validDate(value) { return value && !Number.isNaN(new Date(value).getTime()); }
function bounded(value,min,max,fallback) { const n=Number(value); return Number.isFinite(n) ? Math.max(min,Math.min(max,Math.round(n))) : fallback; }
function required(value,label) { if(typeof value!=='string'||!value.trim()) throw new TypeError(`${label} is required`); return value.trim(); }
function unique(values) { return [...new Set((Array.isArray(values)?values:[]).map((item)=>String(item).trim()).filter(Boolean))]; }
function uniqueNumbers(values,min,max,fallback) { const result=[...new Set((Array.isArray(values)?values:[]).map(Number).filter((n)=>Number.isInteger(n)&&n>=min&&n<=max))].sort((a,b)=>a-b); return result.length?result:fallback; }
function safePatterns(values) { return unique(values).filter((value)=>!value.includes('..')&&!value.startsWith('/')).slice(0,100); }
function text(value) { return typeof value==='string'&&value.trim()?value.trim():null; }
function money(value) { const n=Number(value); return Number.isFinite(n)&&n>=0?Math.round(n*100)/100:0; }
function safe(value) { try { return JSON.parse(JSON.stringify(value)); } catch { return { text:String(value) }; } }

function withTimeout(promise, timeoutMs) {
  const duration = Math.max(1_000, Number(timeoutMs) || 30 * 60_000);
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Automation timed out after ${Math.round(duration / 60000)} minute(s)`)), duration); timer.unref?.(); });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}
