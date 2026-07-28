import { sha256 } from './hash.mjs';

const PRIORITY = { critical: 'P0', high: 'P1', medium: 'P2', low: 'P3', info: 'P3' };
const RISK = { critical: 'critical', high: 'high', medium: 'medium', low: 'low', info: 'low' };

export function createRemediationBacklog(report) {
  const groups = new Map();
  for (const finding of report.findings.filter((item) => item.status !== 'resolved')) {
    const key = `${PRIORITY[finding.severity]}|${finding.domain}|${finding.code}`;
    const current = groups.get(key) ?? [];
    current.push(finding);
    groups.set(key, current);
  }

  return [...groups.entries()].map(([key, findings]) => {
    const first = findings[0];
    const priority = PRIORITY[first.severity];
    const id = `DC-${sha256({ project: report.project.id, key }).slice(0, 8).toUpperCase()}`;
    const files = [...new Set(findings.map((item) => item.file).filter(Boolean))];
    return {
      id,
      priority,
      risk: RISK[first.severity],
      domain: first.domain,
      title: taskTitle(first, findings.length),
      findingCode: first.code,
      findingCount: findings.length,
      affectedFiles: files.slice(0, 25),
      protectedDomain: ['commerce', 'crm', 'security', 'operations'].includes(first.domain),
      acceptanceCriteria: acceptanceCriteria(first, findings),
      requiredEvidence: requiredEvidence(first),
      status: 'proposed',
      sourceFindingIds: findings.map((item) => item.id)
    };
  }).sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title));
}

function taskTitle(finding, count) {
  const suffix = count > 1 ? ` (${count} bulgu)` : '';
  const titles = {
    REQUIRED_CAPABILITY_NOT_DETECTED: 'Eksik kritik ticaret kabiliyetini tasarla ve uygula',
    REQUIRED_CAPABILITY_TESTS_MISSING: 'Kritik ticaret kabiliyeti için otomatik test kapsamı oluştur',
    CRITICAL_JOURNEY_NOT_EVIDENCED: 'Kritik müşteri yolculuğunu uçtan uca kanıtla',
    BROKEN_INTERNAL_LINK: 'Kırık iç bağlantıları düzelt',
    HTML_TITLE_MISSING: 'Eksik sayfa başlıklarını tamamla',
    DUPLICATE_HTML_TITLE: 'Yinelenen sayfa başlıklarını benzersizleştir',
    META_DESCRIPTION_MISSING: 'Eksik meta açıklamalarını tamamla',
    IMAGE_ALT_MISSING: 'Görsellerin erişilebilir alt metinlerini tamamla',
    BROWSER_E2E_FRAMEWORK_NOT_DETECTED: 'Tarayıcı tabanlı E2E test altyapısını kur',
    ENV_FILE_PRESENT: 'Repository içindeki gizli ortam dosyasını kaldır ve anahtarları döndür',
    SECRET_PATTERN: 'Sızmış olabilecek gizli anahtarı kaldır ve döndür'
  };
  return `${titles[finding.code] ?? finding.message}${suffix}`;
}

function acceptanceCriteria(finding, findings) {
  const files = [...new Set(findings.map((item) => item.file).filter(Boolean))];
  const base = [
    'İlgili bulgular yeniden çalıştırılan denetimde kapanmalıdır.',
    'Mevcut kritik kullanıcı yolculuklarında regresyon oluşmamalıdır.',
    'Değişiklik kapsamı ve rollback yöntemi PR açıklamasında belgelenmelidir.'
  ];
  if (finding.domain === 'testing') base.unshift('Başarılı ve başarısız senaryoları kapsayan otomatik testler eklenmelidir.');
  if (finding.domain === 'design' || finding.domain === 'accessibility') base.unshift('375, 390, 768 ve 1440 px görsel kanıtları üretilmelidir.');
  if (finding.domain === 'security') base.unshift('Secret scan ve yetki denetimi temiz sonuç vermelidir.');
  if (files.length) base.push(`Doğrulama en az şu dosyaları kapsamalıdır: ${files.slice(0, 5).join(', ')}.`);
  return base;
}

function requiredEvidence(finding) {
  const evidence = new Set(['diff_review', 'unit_tests']);
  if (['commerce', 'crm'].includes(finding.domain)) ['integration_tests', 'e2e_tests', 'network_trace'].forEach((item) => evidence.add(item));
  if (['design', 'accessibility', 'seo'].includes(finding.domain)) evidence.add('visual_diff');
  if (finding.domain === 'security') evidence.add('security_scan');
  if (['high', 'critical'].includes(finding.severity)) evidence.add('rollback_plan');
  return [...evidence];
}

function priorityRank(priority) {
  return { P0: 0, P1: 1, P2: 2, P3: 3 }[priority] ?? 9;
}
