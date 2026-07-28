import { RISK_WEIGHT, assertEnum, assertNonEmptyString, uniqueStrings } from './contracts.mjs';
import { matchesAnyGlob } from './glob.mjs';

const RISKS = Object.keys(RISK_WEIGHT);

export function normalizePolicy(rawPolicy) {
  if (!rawPolicy || typeof rawPolicy !== 'object') {
    throw new TypeError('Policy must be an object');
  }

  const maxFilesByRisk = {
    low: Number(rawPolicy.maxFilesByRisk?.low ?? 8),
    medium: Number(rawPolicy.maxFilesByRisk?.medium ?? 6),
    high: Number(rawPolicy.maxFilesByRisk?.high ?? 4),
    critical: Number(rawPolicy.maxFilesByRisk?.critical ?? 2)
  };

  for (const [risk, limit] of Object.entries(maxFilesByRisk)) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new TypeError(`maxFilesByRisk.${risk} must be a positive integer`);
    }
  }

  return {
    id: assertNonEmptyString(rawPolicy.id ?? 'default', 'policy.id'),
    protectedPaths: uniqueStrings(rawPolicy.protectedPaths),
    deniedPaths: uniqueStrings(rawPolicy.deniedPaths),
    allowedCommands: uniqueStrings(rawPolicy.allowedCommands),
    deniedCommandFragments: uniqueStrings(rawPolicy.deniedCommandFragments),
    maxFilesByRisk,
    humanApprovalRisks: uniqueStrings(rawPolicy.humanApprovalRisks ?? ['high', 'critical']).map((risk) => assertEnum(risk, RISKS, 'humanApprovalRisk')),
    requiredEvidenceByRisk: rawPolicy.requiredEvidenceByRisk ?? {},
    requiredProsecutorsByRisk: rawPolicy.requiredProsecutorsByRisk ?? {},
    deterministicGates: {
      rejectOnCriticalFinding: rawPolicy.deterministicGates?.rejectOnCriticalFinding !== false,
      rejectOnFailedRequiredEvidence: rawPolicy.deterministicGates?.rejectOnFailedRequiredEvidence !== false,
      rejectOnDeniedPath: rawPolicy.deterministicGates?.rejectOnDeniedPath !== false,
      requireRollbackForRisk: rawPolicy.deterministicGates?.requireRollbackForRisk ?? ['high', 'critical'],
      requireHumanApprovalForProtectedPaths: rawPolicy.deterministicGates?.requireHumanApprovalForProtectedPaths !== false
    }
  };
}

export function evaluateChangeRequest(rawPolicy, changeRequest) {
  const policy = normalizePolicy(rawPolicy);
  const risk = assertEnum(changeRequest.risk, RISKS, 'changeRequest.risk');
  const files = uniqueStrings(changeRequest.files);
  const commands = uniqueStrings(changeRequest.commands);
  const blockers = [];
  const warnings = [];

  if (files.length === 0) {
    blockers.push({ code: 'NO_FILES', message: 'A change request must declare at least one file.' });
  }

  if (files.length > policy.maxFilesByRisk[risk]) {
    blockers.push({
      code: 'FILE_LIMIT_EXCEEDED',
      message: `${risk} risk changes may touch at most ${policy.maxFilesByRisk[risk]} files; received ${files.length}.`
    });
  }

  for (const file of files) {
    if (matchesAnyGlob(file, policy.deniedPaths)) {
      blockers.push({ code: 'DENIED_PATH', file, message: `${file} is denied by policy.` });
    } else if (matchesAnyGlob(file, policy.protectedPaths)) {
      warnings.push({ code: 'PROTECTED_PATH', file, message: `${file} requires human approval.` });
    }
  }

  for (const command of commands) {
    const deniedFragment = policy.deniedCommandFragments.find((fragment) => command.toLowerCase().includes(fragment.toLowerCase()));
    if (deniedFragment) {
      blockers.push({ code: 'DENIED_COMMAND', command, message: `Command contains denied fragment: ${deniedFragment}` });
      continue;
    }

    if (policy.allowedCommands.length > 0 && !policy.allowedCommands.some((prefix) => command === prefix || command.startsWith(`${prefix} `))) {
      blockers.push({ code: 'COMMAND_NOT_ALLOWLISTED', command, message: `Command is not allowlisted: ${command}` });
    }
  }

  const humanApprovalRequired = policy.humanApprovalRisks.includes(risk) || warnings.some((item) => item.code === 'PROTECTED_PATH');

  return {
    policyId: policy.id,
    accepted: blockers.length === 0,
    humanApprovalRequired,
    blockers,
    warnings,
    normalized: { risk, files, commands }
  };
}
