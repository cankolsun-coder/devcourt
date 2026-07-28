export const DEFAULT_SKILL_PACK_IDS = Object.freeze([
  'commerce-architect','technical-seo','crm-lifecycle','design-system','accessibility','application-security','test-regression','performance','debugging-reliability','devops-release',
  'growth-marketing','paid-media','conversion-cro','content-merchandising','analytics-measurement','privacy-consent','product-strategy'
]);

const LEGACY = Object.freeze({
  commerce:'commerce-architect',seo:'technical-seo',crm:'crm-lifecycle',design:'design-system',accessibility:'accessibility',security:'application-security',
  testing:'test-regression',performance:'performance',debugging:'debugging-reliability',operations:'devops-release'
});

export function normalizeSkillIds(values, fallback = DEFAULT_SKILL_PACK_IDS) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return [...new Set(source.map((item) => LEGACY[item] ?? item).filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()))];
}
