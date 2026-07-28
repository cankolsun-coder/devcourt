import { DEFAULT_SKILL_PACK_IDS, normalizeSkillIds } from './skill-ids.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const MODES = ['read_only_audit', 'draft_pr', 'controlled_autonomy'];
const VERTICALS = ['commerce', 'general'];

export async function loadProjectConfig(rootPath, explicitPath = null) {
  const root = path.resolve(rootPath);
  const configPath = explicitPath ? path.resolve(explicitPath) : path.join(root, '.devcourt', 'project.json');
  try {
    const raw = await readFile(configPath, 'utf8');
    return normalizeProjectConfig(JSON.parse(raw), root, configPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    return normalizeProjectConfig({
      schemaVersion: 1,
      projectId: path.basename(root).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      displayName: path.basename(root),
      vertical: 'general',
      operatingMode: 'read_only_audit'
    }, root, null);
  }
}

export function normalizeProjectConfig(raw, rootPath = process.cwd(), sourcePath = null) {
  if (!raw || typeof raw !== 'object') throw new TypeError('Project config must be an object');
  const projectId = required(raw.projectId ?? raw.id, 'projectId');
  const vertical = raw.vertical ?? 'general';
  const operatingMode = raw.operatingMode ?? raw.mode ?? 'read_only_audit';
  if (!VERTICALS.includes(vertical)) throw new TypeError(`vertical must be one of: ${VERTICALS.join(', ')}`);
  if (!MODES.includes(operatingMode)) throw new TypeError(`operatingMode must be one of: ${MODES.join(', ')}`);

  return {
    schemaVersion: Number(raw.schemaVersion ?? 1),
    projectId,
    displayName: required(raw.displayName ?? projectId, 'displayName'),
    vertical,
    operatingMode,
    rootPath: path.resolve(rootPath),
    sourcePath,
    criticalJourneys: normalizeJourneys(raw.criticalJourneys),
    requiredCapabilities: unique(raw.requiredCapabilities),
    enabledSkills: normalizeSkillIds(raw.enabledSkills, DEFAULT_SKILL_PACK_IDS),
    releaseGates: {
      openP0Allowed: number(raw.releaseGates?.openP0Allowed ?? raw.quality?.openP0Allowed, 0),
      openP1Allowed: number(raw.releaseGates?.openP1Allowed ?? raw.quality?.openP1Allowed, 0),
      criticalJourneyPassRate: number(raw.releaseGates?.criticalJourneyPassRate ?? raw.quality?.criticalJourneyPassRate, 100),
      criticalConsoleErrorsAllowed: number(raw.releaseGates?.criticalConsoleErrorsAllowed ?? raw.quality?.criticalConsoleErrorsAllowed, 0),
      unapprovedVisualRegressionsAllowed: number(raw.releaseGates?.unapprovedVisualRegressionsAllowed ?? raw.quality?.unapprovedVisualRegressionsAllowed, 0),
      minimumOverallScore: number(raw.releaseGates?.minimumOverallScore ?? raw.quality?.minimumOverallScore, 85),
      minimumSecurityScore: number(raw.releaseGates?.minimumSecurityScore ?? raw.quality?.minimumSecurityScore, 90),
      minimumTestingScore: number(raw.releaseGates?.minimumTestingScore ?? raw.quality?.minimumTestingScore, 85)
    },
    automation: {
      directPush: raw.automation?.directPush === true,
      automaticMerge: raw.automation?.automaticMerge === true,
      draftPullRequestsOnly: raw.automation?.draftPullRequestsOnly !== false,
      maximumConcurrentCases: number(raw.automation?.maximumConcurrentCases, 1),
      maximumOpenAgentPullRequests: number(raw.automation?.maximumOpenAgentPullRequests, 2)
    }
  };
}

function normalizeJourneys(journeys) {
  if (!Array.isArray(journeys)) return [];
  return journeys.map((journey, index) => ({
    id: required(journey.id ?? `journey-${index + 1}`, 'criticalJourney.id'),
    name: required(journey.name ?? journey.id, 'criticalJourney.name'),
    requiredCapabilities: unique(journey.requiredCapabilities),
    requiredRoutes: unique(journey.requiredRoutes),
    requiredEvidence: unique(journey.requiredEvidence)
  }));
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim()))];
}

function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value.trim();
}

function number(value, fallback) {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed) || parsed < 0) throw new TypeError('Numeric configuration values must be non-negative');
  return parsed;
}
