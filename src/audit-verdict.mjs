export function decideAuditDisposition({ report, backlog, prosecutorReviews, projectConfig }) {
  const p0 = backlog.filter((item) => item.priority === 'P0').length;
  const p1 = backlog.filter((item) => item.priority === 'P1').length;
  const rejected = prosecutorReviews.filter((item) => item.decision === 'reject');
  const changes = prosecutorReviews.filter((item) => item.decision === 'changes_required');
  const journeyPassRate = report.journeys.length
    ? Math.round(report.journeys.filter((item) => item.status === 'evidenced').length / report.journeys.length * 100)
    : 0;

  const gateFailures = [];
  if (p0 > projectConfig.releaseGates.openP0Allowed) gateFailures.push({ code: 'OPEN_P0_LIMIT', actual: p0, allowed: projectConfig.releaseGates.openP0Allowed });
  if (p1 > projectConfig.releaseGates.openP1Allowed) gateFailures.push({ code: 'OPEN_P1_LIMIT', actual: p1, allowed: projectConfig.releaseGates.openP1Allowed });
  if (report.journeys.length && journeyPassRate < projectConfig.releaseGates.criticalJourneyPassRate) {
    gateFailures.push({ code: 'CRITICAL_JOURNEY_GATE', actual: journeyPassRate, required: projectConfig.releaseGates.criticalJourneyPassRate });
  }
  if (report.scorecard.overall < projectConfig.releaseGates.minimumOverallScore) gateFailures.push({ code: 'MINIMUM_OVERALL_SCORE', actual: report.scorecard.overall, required: projectConfig.releaseGates.minimumOverallScore });
  if ((report.scorecard.dimensions.security ?? 0) < projectConfig.releaseGates.minimumSecurityScore) gateFailures.push({ code: 'MINIMUM_SECURITY_SCORE', actual: report.scorecard.dimensions.security ?? 0, required: projectConfig.releaseGates.minimumSecurityScore });
  if ((report.scorecard.dimensions.testing ?? 0) < projectConfig.releaseGates.minimumTestingScore) gateFailures.push({ code: 'MINIMUM_TESTING_SCORE', actual: report.scorecard.dimensions.testing ?? 0, required: projectConfig.releaseGates.minimumTestingScore });

  let status = 'healthy';
  if (rejected.length || p0 > 0) status = 'critical_blockers';
  else if (changes.length || p1 > 0) status = 'remediation_required';
  else if (backlog.length > 0) status = 'healthy_with_notes';

  return {
    status,
    releaseRecommendation: gateFailures.length ? 'blocked' : 'eligible_for_human_review',
    gateFailures,
    journeyPassRate,
    openP0: p0,
    openP1: p1,
    score: report.scorecard.overall,
    statement: statement(status, gateFailures.length)
  };
}

function statement(status, blocked) {
  if (status === 'critical_blockers') return 'Kritik engeller kapatılmadan sistem güvenli veya üretime hazır kabul edilemez.';
  if (status === 'remediation_required') return 'Yüksek öncelikli düzeltmeler ve kanıtlar tamamlanmalıdır.';
  if (blocked) return 'Kalite kapıları henüz karşılanmadı.';
  if (status === 'healthy_with_notes') return 'Kritik engel bulunmadı; planlı iyileştirmeler öneriliyor.';
  return 'Mevcut statik kanıtlar kalite kapılarıyla uyumlu.';
}
