import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { auditRepository } from './audit-engine.mjs';
import { COMMERCE_CAPABILITIES } from './capability-catalog.mjs';
import { sha256 } from './hash.mjs';

const TEXT_LIMIT = 1_000_000;
const DOMAIN_BY_CODE = {
  ENV_FILE_PRESENT: 'security', SECRET_PATTERN: 'security',
  TESTS_NOT_FOUND: 'testing', LOCKFILE_MISSING: 'operations', PROJECT_README_MISSING: 'operations',
  CONSOLE_LOG: 'debugging', PLACEHOLDER_COPY: 'design', TODO_PRESENT: 'debugging', FIXME_PRESENT: 'debugging'
};

export async function auditCommerceRepository(rootPath, projectConfig) {
  const base = await auditRepository(rootPath);
  const root = base.root;
  const files = await collectTextFiles(root);
  const fileSet = new Set(files.map((item) => item.relative));
  const findings = base.findings.map((item) => ({ ...item, domain: DOMAIN_BY_CODE[item.code] ?? 'quality', confidence: 'deterministic' }));
  const pages = [];
  const titles = new Map();
  const descriptions = new Map();
  const internalLinks = [];

  for (const file of files.filter((item) => item.extension === '.html')) {
    const page = inspectHtml(file.relative, file.content);
    pages.push(page);
    page.links.forEach((href) => internalLinks.push({ source: file.relative, href }));

    if (!page.title) findings.push(issue('HTML_TITLE_MISSING', 'high', 'seo', 'HTML page is missing a title.', file.relative));
    else addOccurrence(titles, page.title, file.relative);
    if (!page.description) findings.push(issue('META_DESCRIPTION_MISSING', 'medium', 'seo', 'HTML page is missing a meta description.', file.relative));
    else addOccurrence(descriptions, page.description, file.relative);
    if (!page.canonical) findings.push(issue('CANONICAL_MISSING', 'medium', 'seo', 'HTML page is missing a canonical URL.', file.relative));
    if (!page.openGraphTitle || !page.openGraphDescription) findings.push(issue('OPEN_GRAPH_METADATA_INCOMPLETE', 'low', 'seo', 'Open Graph title or description is missing.', file.relative));
    if (page.h1Count === 0) findings.push(issue('H1_MISSING', 'medium', 'seo', 'HTML page does not contain an H1 heading.', file.relative));
    if (page.h1Count > 1) findings.push(issue('MULTIPLE_H1', 'low', 'seo', `HTML page contains ${page.h1Count} H1 headings.`, file.relative));
    if (page.imagesWithoutAlt > 0) findings.push(issue('IMAGE_ALT_MISSING', 'medium', 'accessibility', `${page.imagesWithoutAlt} image(s) do not have meaningful alt text.`, file.relative));
    if (page.imagesWithoutDimensions > 0) findings.push(issue('IMAGE_DIMENSIONS_MISSING', 'low', 'performance', `${page.imagesWithoutDimensions} image(s) do not declare width and height.`, file.relative));
    if (page.imagesWithoutLazyLoading > 2) findings.push(issue('IMAGE_LAZY_LOADING_MISSING', 'low', 'performance', `${page.imagesWithoutLazyLoading} non-priority image(s) do not declare lazy loading.`, file.relative));
    if (page.blockingScripts > 0) findings.push(issue('RENDER_BLOCKING_SCRIPT', 'medium', 'performance', `${page.blockingScripts} script(s) may block initial rendering.`, file.relative));
    if (page.buttonsWithoutType > 0) findings.push(issue('BUTTON_TYPE_MISSING', 'low', 'accessibility', `${page.buttonsWithoutType} button(s) do not declare type.`, file.relative));
    if (page.inputsWithoutLabels > 0) findings.push(issue('FORM_LABEL_MISSING', 'medium', 'accessibility', `${page.inputsWithoutLabels} form control(s) do not have a detectable label.`, file.relative));
    if (page.invalidAnchors > 0) findings.push(issue('INVALID_LINK_TARGET', 'medium', 'design', `${page.invalidAnchors} anchor(s) use an empty or JavaScript target.`, file.relative));
    if (!page.language) findings.push(issue('DOCUMENT_LANGUAGE_MISSING', 'medium', 'accessibility', 'HTML document does not declare a language.', file.relative));
  }

  addDuplicateFindings(titles, 'DUPLICATE_HTML_TITLE', 'Title', findings);
  addDuplicateFindings(descriptions, 'DUPLICATE_META_DESCRIPTION', 'Meta description', findings);

  const allText = files.map((file) => `${file.relative}\n${file.content}`).join('\n');
  const sourceFiles = files.filter((file) => !file.relative.startsWith('.devcourt/') && !isTestFile(file.relative));
  const hasRobots = fileSet.has('robots.txt');
  const hasSitemap = fileSet.has('sitemap.xml');
  const hasHeaders = fileSet.has('_headers') || /content-security-policy/i.test(allText);
  const hasCi = files.some((file) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(file.relative));
  const hasResponsiveCss = files.filter((file) => file.extension === '.css').some((file) => /@media\s*\(/i.test(file.content));
  const hasFocusStyles = files.filter((file) => file.extension === '.css').some((file) => /:focus-visible|:focus\b/i.test(file.content));
  const hasCrmConsent = /consent|permission|kvkk|unsubscribe|suppression|opt[-_ ]?out/i.test(allText);
  const hasCrmEvents = /user_registered|product_viewed|add(?:ed)?_to_cart|checkout_started|order_(?:completed|created)|payment_failed|refund_completed|customer[-_ ]event/i.test(allText);
  const hasErrorMonitoring = /sentry|observability|error monitoring|captureexception|window\.onerror|unhandledrejection/i.test(allText);
  const hasStructuredData = /application\/ld\+json|schema\.org/i.test(allText);

  if (projectConfig.vertical === 'commerce' && !hasRobots) findings.push(issue('ROBOTS_TXT_MISSING', 'medium', 'seo', 'robots.txt was not detected.', null));
  if (projectConfig.vertical === 'commerce' && !hasSitemap) findings.push(issue('SITEMAP_MISSING', 'medium', 'seo', 'sitemap.xml was not detected.', null));
  if (projectConfig.vertical === 'commerce' && !hasStructuredData) findings.push(issue('STRUCTURED_DATA_NOT_DETECTED', 'medium', 'seo', 'Structured data signal was not detected.', null));
  if (!hasHeaders) findings.push(issue('CSP_NOT_DETECTED', 'high', 'security', 'A Content-Security-Policy was not detected in headers or application configuration.', null));
  if (!hasCi) findings.push(issue('CI_WORKFLOW_NOT_DETECTED', 'medium', 'operations', 'No GitHub Actions workflow was detected.', null));
  if (pages.length > 0 && !hasResponsiveCss) findings.push(issue('RESPONSIVE_CSS_NOT_DETECTED', 'high', 'design', 'No responsive media-query signal was detected in CSS.', null));
  if (pages.length > 0 && !hasFocusStyles) findings.push(issue('FOCUS_STYLE_NOT_DETECTED', 'medium', 'accessibility', 'No keyboard focus style signal was detected in CSS.', null));
  if ((projectConfig.requiredCapabilities ?? []).includes('crm') && !hasCrmEvents) findings.push(issue('CRM_EVENT_CONTRACT_NOT_DETECTED', 'high', 'crm', 'A defined CRM/customer event contract was not detected.', null));
  if ((projectConfig.requiredCapabilities ?? []).includes('crm') && !hasCrmConsent) findings.push(issue('CRM_CONSENT_SUPPRESSION_NOT_DETECTED', 'high', 'crm', 'Consent, unsubscribe or suppression enforcement was not detected.', null));
  if ((projectConfig.requiredCapabilities ?? []).includes('observability') && !hasErrorMonitoring) findings.push(issue('ERROR_MONITORING_NOT_DETECTED', 'high', 'debugging', 'Unhandled-error monitoring or exception capture was not detected.', null));

  for (const file of sourceFiles) {
    if (Buffer.byteLength(file.content, 'utf8') > 300_000) findings.push(issue('LARGE_SOURCE_FILE', 'medium', 'performance', 'Source file exceeds 300 KB and should be reviewed for splitting or build output leakage.', file.relative));
    if (/\b(?:eval|new Function)\s*\(/.test(file.content)) findings.push(issue('DYNAMIC_CODE_EXECUTION', 'critical', 'security', 'Dynamic code execution API detected.', file.relative));
    if (/\b(?:SUPABASE_SERVICE_ROLE_KEY|service_role)\b/i.test(file.content) && /\.(?:js|mjs|cjs|ts|tsx|jsx|html)$/i.test(file.relative)) findings.push(issue('PRIVILEGED_KEY_CLIENT_SIGNAL', 'critical', 'security', 'A privileged service-role key signal appears in client-consumable source.', file.relative));
    if (/\.innerHTML\s*=|insertAdjacentHTML\s*\(/.test(file.content)) findings.push(issue('UNSAFE_HTML_SINK', 'medium', 'security', 'Raw HTML DOM sink detected; verify sanitization and trusted input boundaries.', file.relative));
    if (/catch\s*\([^)]*\)\s*\{\s*\}/s.test(file.content)) findings.push(issue('EMPTY_CATCH_BLOCK', 'medium', 'debugging', 'Empty catch block may hide operational failures.', file.relative));
  }

  for (const link of internalLinks) {
    const resolved = resolveStaticLink(link.source, link.href);
    if (resolved && !routeExists(resolved, fileSet)) findings.push(issue('BROKEN_INTERNAL_LINK', 'high', 'design', `Internal link target was not found: ${link.href}`, link.source));
  }

  const capabilities = inspectCapabilities(files, projectConfig);
  const required = new Set(projectConfig.requiredCapabilities ?? []);
  for (const journey of projectConfig.criticalJourneys ?? []) journey.requiredCapabilities.forEach((id) => required.add(id));

  for (const capability of capabilities) {
    if (required.has(capability.id) && capability.maturity === 0) {
      findings.push(issue('REQUIRED_CAPABILITY_NOT_DETECTED', 'high', capabilityDomain(capability.id), `Required capability was not detected: ${capability.name}`, null, { capabilityId: capability.id }));
    } else if (required.has(capability.id) && capability.testSignals === 0) {
      findings.push(issue('REQUIRED_CAPABILITY_TESTS_MISSING', 'high', 'testing', `No automated test signal was detected for required capability: ${capability.name}`, null, { capabilityId: capability.id }));
    }
  }

  const journeys = inspectJourneys(projectConfig.criticalJourneys ?? [], pages, capabilities);
  for (const journey of journeys.filter((item) => item.status !== 'evidenced')) {
    findings.push(issue('CRITICAL_JOURNEY_NOT_EVIDENCED', 'high', 'commerce', `Critical journey is not fully evidenced: ${journey.name}`, null, { journeyId: journey.id, missing: journey.missing }));
  }

  if (projectConfig.vertical === 'commerce' && !files.some((item) => /playwright|cypress/i.test(item.relative + item.content.slice(0, 500)))) {
    findings.push(issue('BROWSER_E2E_FRAMEWORK_NOT_DETECTED', 'high', 'testing', 'No browser E2E test framework signal was detected.', null));
  }

  const deduped = dedupeFindings(findings).sort(sortFindings);
  const scorecard = buildScorecard(deduped, capabilities, journeys, pages);

  return {
    ...base,
    auditType: projectConfig.vertical === 'commerce' ? 'commerce_readiness' : 'repository_readiness',
    project: {
      id: projectConfig.projectId,
      displayName: projectConfig.displayName,
      vertical: projectConfig.vertical,
      operatingMode: projectConfig.operatingMode
    },
    findings: deduped,
    summary: summarize(deduped),
    inventory: {
      htmlPages: pages.length,
      textFiles: files.length,
      testFiles: files.filter((item) => isTestFile(item.relative)).length,
      routes: pages.map((page) => page.route),
      capabilitiesDetected: capabilities.filter((item) => item.maturity > 0).length,
      capabilitiesTotal: capabilities.length
    },
    pages,
    capabilities,
    journeys,
    scorecard,
    fingerprint: sha256({ files: files.map((item) => [item.relative, item.hash]), projectId: projectConfig.projectId })
  };
}

async function collectTextFiles(root) {
  const output = [];
  const { readdir, stat } = await import('node:fs/promises');
  const ignored = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'reports', '.next', '.wrangler', 'platform-data']);
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (ignored.has(entry.name)) continue;
      const absolute = path.join(directory, entry.name);
      const relativePath = path.relative(root, absolute).replaceAll('\\', '/');
      if (relativePath === '.devcourt/data' || relativePath.startsWith('.devcourt/data/')) continue;
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) {
        const extension = path.extname(entry.name).toLowerCase();
        const textName = ['robots.txt', 'sitemap.xml', '_headers', '_redirects'].includes(entry.name);
        if (!textName && !['.html', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.yml', '.yaml', '.sql', '.css', '.txt', '.xml'].includes(extension)) continue;
        const info = await stat(absolute);
        if (info.size > TEXT_LIMIT) continue;
        const content = await readFile(absolute, 'utf8').catch(() => null);
        if (content === null) continue;
        const relative = path.relative(root, absolute).replaceAll('\\', '/');
        output.push({ absolute, relative, extension, content, hash: sha256(content) });
      }
    }
  }
  await walk(root);
  return output;
}

function inspectHtml(relative, html) {
  const title = match(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = metaContent(html, 'name', 'description');
  const language = match(html, /<html\s+[^>]*lang=["']([^"']+)["']/i);
  const canonical = linkHref(html, 'canonical');
  const openGraphTitle = metaContent(html, 'property', 'og:title');
  const openGraphDescription = metaContent(html, 'property', 'og:description');
  const imageTags = [...html.matchAll(/<img\b[^>]*>/gi)].map((item) => item[0]);
  const buttonTags = [...html.matchAll(/<button\b[^>]*>/gi)].map((item) => item[0]);
  const inputTags = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)].map((item) => item[0]).filter((tag) => !/type=["']hidden["']/i.test(tag));
  const labelFors = new Set([...html.matchAll(/<label\b[^>]*for=["']([^"']+)["']/gi)].map((item) => item[1]));
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)].map((item) => item[1].trim());
  const scriptTags = [...html.matchAll(/<script\b[^>]*src=["'][^"']+["'][^>]*>/gi)].map((item) => item[0]);
  return {
    file: relative,
    route: routeForFile(relative),
    title: clean(title),
    description: clean(description),
    language: clean(language),
    canonical: clean(canonical),
    openGraphTitle: clean(openGraphTitle),
    openGraphDescription: clean(openGraphDescription),
    h1Count: [...html.matchAll(/<h1\b/gi)].length,
    imagesWithoutAlt: imageTags.filter((tag) => !/\balt=["'][^"']*["']/i.test(tag)).length,
    imagesWithoutDimensions: imageTags.filter((tag) => !/\bwidth=["'][^"']+["']/i.test(tag) || !/\bheight=["'][^"']+["']/i.test(tag)).length,
    imagesWithoutLazyLoading: imageTags.slice(1).filter((tag) => !/\bloading=["']lazy["']/i.test(tag)).length,
    blockingScripts: scriptTags.filter((tag) => !/\b(?:defer|async)\b/i.test(tag) && !/\btype=["']module["']/i.test(tag)).length,
    buttonsWithoutType: buttonTags.filter((tag) => !/\btype=["'][^"']+["']/i.test(tag)).length,
    inputsWithoutLabels: inputTags.filter((tag) => {
      const id = tag.match(/\bid=["']([^"']+)["']/i)?.[1];
      return !/\baria-label(?:ledby)?=["'][^"']+["']/i.test(tag) && !(id && labelFors.has(id));
    }).length,
    invalidAnchors: links.filter((href) => href === '' || href === '#' || /^javascript:/i.test(href)).length,
    links: links.filter(isInternalLink)
  };
}

function inspectCapabilities(files, projectConfig) {
  const requested = new Set(projectConfig.requiredCapabilities ?? []);
  for (const journey of projectConfig.criticalJourneys ?? []) journey.requiredCapabilities.forEach((id) => requested.add(id));
  return COMMERCE_CAPABILITIES.map((capability) => {
    const implementationFiles = files.filter((file) => !file.relative.startsWith('.devcourt/') && file.extension !== '.md' && !isTestFile(file.relative) && containsTerm(file, capability.implementationTerms));
    const testFiles = files.filter((file) => !file.relative.startsWith('.devcourt/') && isTestFile(file.relative) && containsTerm(file, capability.testTerms));
    const e2eFiles = testFiles.filter((file) => /e2e|playwright|cypress|journey|smoke/i.test(file.relative + file.content.slice(0, 500)));
    const documentationFiles = files.filter((file) => file.extension === '.md' && containsTerm(file, capability.implementationTerms));
    let maturity = 0;
    if (implementationFiles.length > 0) maturity = 35;
    if (testFiles.length > 0) maturity = 65;
    if (e2eFiles.length > 0) maturity = 85;
    if (e2eFiles.length > 0 && documentationFiles.length > 0) maturity = 100;
    return {
      id: capability.id,
      name: capability.name,
      required: requested.has(capability.id),
      maturity,
      implementationSignals: implementationFiles.length,
      testSignals: testFiles.length,
      e2eSignals: e2eFiles.length,
      documentationSignals: documentationFiles.length,
      evidenceFiles: [...new Set([...implementationFiles, ...testFiles].map((file) => file.relative))].slice(0, 12)
    };
  });
}

function inspectJourneys(journeys, pages, capabilities) {
  const routes = new Set(pages.map((page) => page.route));
  const capabilityMap = new Map(capabilities.map((item) => [item.id, item]));
  return journeys.map((journey) => {
    const missingCapabilities = journey.requiredCapabilities.filter((id) => (capabilityMap.get(id)?.maturity ?? 0) < 85);
    const missingRoutes = journey.requiredRoutes.filter((route) => !routes.has(route));
    const missingEvidence = journey.requiredEvidence.filter((type) => type !== 'static_route' || pages.length === 0);
    const missing = { capabilities: missingCapabilities, routes: missingRoutes, evidence: missingEvidence };
    const missingCount = missingCapabilities.length + missingRoutes.length + missingEvidence.length;
    return { ...journey, status: missingCount === 0 ? 'evidenced' : 'not_evidenced', missing };
  });
}

function buildScorecard(findings, capabilities, journeys, pages) {
  const domains = ['commerce', 'testing', 'security', 'design', 'accessibility', 'seo', 'performance', 'operations', 'crm', 'debugging', 'quality'];
  const penalties = { critical: 30, high: 16, medium: 7, low: 2, info: 0 };
  const scores = {};
  for (const domain of domains) {
    const domainFindings = findings.filter((item) => item.domain === domain);
    scores[domain] = clamp(100 - domainFindings.reduce((sum, item) => sum + penalties[item.severity], 0));
  }
  if (capabilities.length) scores.commerce = Math.round(capabilities.reduce((sum, item) => sum + item.maturity, 0) / capabilities.length);
  if (journeys.length) {
    const journeyScore = Math.round(journeys.filter((item) => item.status === 'evidenced').length / journeys.length * 100);
    scores.commerce = Math.round((scores.commerce + journeyScore) / 2);
  }
  if (pages.length === 0) {
    scores.design = Math.min(scores.design, 40);
    scores.accessibility = Math.min(scores.accessibility, 40);
    scores.seo = Math.min(scores.seo, 40);
    scores.performance = Math.min(scores.performance, 50);
  }
  const overall = Math.round(Object.values(scores).reduce((sum, score) => sum + score, 0) / Object.keys(scores).length);
  return { overall, dimensions: scores };
}

function addOccurrence(map, value, file) {
  const occurrences = map.get(value) ?? [];
  occurrences.push(file);
  map.set(value, occurrences);
}

function addDuplicateFindings(map, code, label, findings) {
  for (const [value, files] of map) {
    if (files.length > 1) files.forEach((file) => findings.push(issue(code, 'medium', 'seo', `${label} is duplicated across ${files.length} pages: ${value}`, file)));
  }
}

function metaContent(html, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return match(html, new RegExp(`<meta\\s+[^>]*${attribute}=["']${escaped}["'][^>]*content=["']([^"']*)["'][^>]*>`, 'i'))
    || match(html, new RegExp(`<meta\\s+[^>]*content=["']([^"']*)["'][^>]*${attribute}=["']${escaped}["'][^>]*>`, 'i'));
}

function linkHref(html, rel) {
  const escaped = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return match(html, new RegExp(`<link\\s+[^>]*rel=["']${escaped}["'][^>]*href=["']([^"']+)["'][^>]*>`, 'i'))
    || match(html, new RegExp(`<link\\s+[^>]*href=["']([^"']+)["'][^>]*rel=["']${escaped}["'][^>]*>`, 'i'));
}

function resolveStaticLink(source, href) {
  if (!isInternalLink(href)) return null;
  const cleanHref = href.split(/[?#]/)[0];
  if (!cleanHref || cleanHref === '/') return 'index.html';
  const normalized = cleanHref.startsWith('/') ? cleanHref.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(source), cleanHref));
  if (normalized.endsWith('/')) return `${normalized}index.html`;
  return normalized;
}

function routeExists(target, fileSet) {
  if (fileSet.has(target)) return true;
  if (!path.posix.extname(target) && fileSet.has(`${target}.html`)) return true;
  if (!path.posix.extname(target) && fileSet.has(`${target}/index.html`)) return true;
  return false;
}

function routeForFile(file) {
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html')) return `/${file.slice(0, -'index.html'.length)}`;
  return `/${file}`;
}

function containsTerm(file, terms) {
  const haystack = `${file.relative}\n${file.content}`.toLowerCase();
  return terms.some((term) => haystack.includes(term.toLowerCase()));
}

function isTestFile(file) {
  return /(^|\/)(test|tests|e2e|specs?|qa)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/i.test(file);
}

function isInternalLink(href) {
  return !/^(?:https?:|mailto:|tel:|data:|#)/i.test(href);
}

function match(content, regex) {
  return content.match(regex)?.[1] ?? '';
}

function clean(value) {
  return String(value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function issue(code, severity, domain, message, file = null, metadata = {}) {
  return {
    id: `${code}:${file ?? 'project'}:${sha256(metadata).slice(0, 8)}`,
    code,
    severity,
    domain,
    status: 'open',
    message,
    file,
    line: null,
    metadata,
    confidence: metadata.confidence ?? 'deterministic'
  };
}

function capabilityDomain(id) {
  if (['crm', 'email', 'analytics'].includes(id)) return 'crm';
  if (['auth'].includes(id)) return 'security';
  return 'commerce';
}

function dedupeFindings(findings) {
  const seen = new Set();
  return findings.filter((item) => {
    const key = `${item.code}|${item.file ?? ''}|${item.line ?? ''}|${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sortFindings(a, b) {
  const rank = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
  return rank[b.severity] - rank[a.severity] || a.domain.localeCompare(b.domain) || a.code.localeCompare(b.code);
}

function summarize(findings) {
  const summary = { total: findings.length, info: 0, low: 0, medium: 0, high: 0, critical: 0, releaseBlocked: false };
  findings.forEach((item) => { summary[item.severity] += 1; });
  summary.releaseBlocked = summary.critical > 0 || summary.high > 0;
  return summary;
}

function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}
