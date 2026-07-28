import { randomUUID } from 'node:crypto';
import { auditCommerceRepository } from './commerce-audit-engine.mjs';
import { createRemediationBacklog } from './backlog-engine.mjs';
import { prosecuteAudit } from './prosecutor-engine.mjs';
import { decideAuditDisposition } from './audit-verdict.mjs';
import { assessSkills } from './skill-registry.mjs';
import { assessSkillPacks } from './skill-pack-registry.mjs';
import { createOpportunityPortfolio, summarizeOpportunityPortfolio } from './opportunity-engine.mjs';

export async function runReadOnlyAudit({ rootPath, projectConfig, runStore, ledger, skillPacks = null }) {
  const id = `AUD-${randomUUID()}`;
  const startedAt = new Date().toISOString();
  const timeline = [];

  const stage = async (name, actor, payload = {}) => {
    const event = { name, actor, at: new Date().toISOString(), payload };
    timeline.push(event);
    if (ledger) await ledger.append({ type: `audit.${name}`, actor, caseId: id, payload });
    return event;
  };

  await stage('received', 'orchestrator', { projectId: projectConfig.projectId, mode: projectConfig.operatingMode });
  await stage('inventory_started', 'repository-inspector');
  const report = await auditCommerceRepository(rootPath, projectConfig);
  await stage('inventory_completed', 'repository-inspector', {
    scannedFiles: report.scannedFiles,
    findings: report.summary.total,
    fingerprint: report.fingerprint
  });

  const backlog = createRemediationBacklog(report);
  await stage('backlog_created', 'planner-agent', {
    tasks: backlog.length,
    p0: backlog.filter((item) => item.priority === 'P0').length,
    p1: backlog.filter((item) => item.priority === 'P1').length
  });

  const skillAssessments = skillPacks?.length ? assessSkillPacks(report, skillPacks, projectConfig.enabledSkills) : assessSkills(report, projectConfig.enabledSkills);
  await stage('skills_assessed', 'skill-orchestrator', { skills: skillAssessments.length, blocked: skillAssessments.filter((item) => item.status === 'blocked').length });

  const opportunities = createOpportunityPortfolio(report, { projectName: projectConfig.displayName, enabledSkillIds: projectConfig.enabledSkills });
  const opportunitySummary = summarizeOpportunityPortfolio(opportunities);
  await stage('opportunities_created', 'opportunity-engine', opportunitySummary);

  const prosecutorReviews = prosecuteAudit(report);
  for (const review of prosecutorReviews) {
    await stage('prosecutor_reviewed', `${review.role}-prosecutor`, {
      decision: review.decision,
      findingCount: review.findingCount,
      citedFindingIds: review.citedFindingIds
    });
  }

  const verdict = decideAuditDisposition({ report, backlog, prosecutorReviews, projectConfig });
  await stage('judge_decided', 'supreme-judge', verdict);
  const ledgerVerification = ledger ? await ledger.verify() : { valid: true, entries: 0, headHash: null, errors: [] };

  const run = {
    id,
    type: 'read_only_audit',
    projectId: projectConfig.projectId,
    projectName: projectConfig.displayName,
    operatingMode: projectConfig.operatingMode,
    status: 'completed',
    startedAt,
    completedAt: new Date().toISOString(),
    report,
    backlog,
    prosecutorReviews,
    skillAssessments,
    opportunities,
    opportunitySummary,
    verdict,
    timeline,
    evidenceLedger: ledgerVerification
  };
  if (runStore) await runStore.save(run);
  return run;
}
