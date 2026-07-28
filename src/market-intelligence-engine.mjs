import { randomUUID } from 'node:crypto';

/**
 * Evidence-first commerce intelligence. This module does not pretend that a
 * single scraped price is truth: it separates observed price, reference price,
 * shipping and promotion evidence, then scores anomalies.
 */
export function analyzeProductMarket(input = {}) {
  const product = {
    id: String(input.id ?? `PRODUCT-${randomUUID()}`),
    sku: input.sku ?? null,
    name: String(input.name ?? 'Ürün'),
    ownPrice: number(input.ownPrice),
    currency: input.currency ?? 'TRY',
    observedAt: input.observedAt ?? new Date().toISOString()
  };
  const offers = normalizeOffers(input.offers ?? []);
  const own = {
    seller: input.ownSeller ?? 'COSMOSKIN',
    price: product.ownPrice,
    effectivePrice: product.ownPrice + number(input.ownShippingCost),
    url: input.ownUrl ?? null,
    stock: input.ownStock ?? null
  };
  const ranked = [...offers, own].filter((item) => item.effectivePrice > 0).sort((a, b) => a.effectivePrice - b.effectivePrice);
  const competitorOffers = ranked.filter((item) => item.seller !== own.seller);
  const lowest = competitorOffers[0] ?? null;
  const median = medianOf(competitorOffers.map((item) => item.effectivePrice));
  const priceGapPercent = lowest && own.effectivePrice > 0 ? round(((own.effectivePrice - lowest.effectivePrice) / own.effectivePrice) * 100) : 0;
  const marketPosition = !lowest ? 'no_competitor_evidence' : priceGapPercent >= 10 ? 'above_market' : priceGapPercent <= -10 ? 'below_market' : 'market_aligned';

  const anomalies = [];
  for (const offer of offers) {
    const discount = offer.referencePrice > offer.price ? ((offer.referencePrice - offer.price) / offer.referencePrice) * 100 : 0;
    const effectiveDiscount = offer.referencePrice > offer.effectivePrice ? ((offer.referencePrice - offer.effectivePrice) / offer.referencePrice) * 100 : 0;
    if (offer.referencePrice > 0 && discount >= 20 && offer.referencePrice > offer.historicalMax * 1.05) {
      anomalies.push({
        type: 'inflated_reference_price',
        severity: 'high',
        seller: offer.seller,
        message: `${offer.seller} görünen referans fiyatını geçmiş gözlenen maksimum fiyatın üzerinde gösteriyor.`,
        evidence: { referencePrice: offer.referencePrice, historicalMax: offer.historicalMax, currentPrice: offer.price }
      });
    }
    if (offer.referencePrice > 0 && discount >= 30 && effectiveDiscount < discount - 8) {
      anomalies.push({
        type: 'discount_framing',
        severity: 'medium',
        seller: offer.seller,
        message: `${offer.seller} yüksek indirim oranı gösterirken kargo/ek maliyetler efektif indirimi azaltıyor.`,
        evidence: { displayedDiscount: round(discount), effectiveDiscount: round(effectiveDiscount), shippingCost: offer.shippingCost }
      });
    }
    if (offer.previousPrice && offer.price >= offer.previousPrice && offer.referencePrice > offer.previousPrice * 1.15) {
      anomalies.push({
        type: 'reference_price_jump',
        severity: 'high',
        seller: offer.seller,
        message: `${offer.seller} referans fiyatını kısa sürede yükseltmiş olabilir; kampanya oranı tek başına güvenilir sinyal değil.`,
        evidence: { previousPrice: offer.previousPrice, currentPrice: offer.price, referencePrice: offer.referencePrice }
      });
    }
  }

  const recommendations = [];
  if (marketPosition === 'above_market') recommendations.push({ priority: 'P1', action: 'price_or_value_review', message: `Rakiplerin en düşük efektif fiyatı ${format(lowest?.effectivePrice, product.currency)}. Fiyatı düşürmek yerine bundle, hediye, hızlı kargo veya içerik avantajı ile değer farkını kanıtlayın.` });
  if (marketPosition === 'market_aligned') recommendations.push({ priority: 'P2', action: 'conversion_review', message: 'Fiyat farkı belirleyici görünmüyor; dönüşüm düşüşünü trafik, stok, yorum, teslimat, kampanya ve landing page sinyalleriyle birlikte inceleyin.' });
  if (anomalies.some((item) => item.severity === 'high')) recommendations.push({ priority: 'P1', action: 'competitor_promo_monitoring', message: 'Rakip kampanya iddialarını tarihsel fiyat kanıtıyla izleyin; sadece görünen indirim yüzdesine göre karar vermeyin.' });
  if (median > 0 && own.effectivePrice < median * 0.85) recommendations.push({ priority: 'P2', action: 'margin_guard', message: 'Ürün piyasa medyanının belirgin altında. Marj kaybı ve gereksiz fiyat savaşı riski için fiyatlandırma politikasını gözden geçirin.' });

  return {
    product,
    ownOffer: own,
    competitorOffers,
    summary: {
      marketPosition,
      lowestCompetitorPrice: lowest?.effectivePrice ?? null,
      medianCompetitorPrice: median,
      priceGapPercent,
      competitorCount: competitorOffers.length,
      anomalyCount: anomalies.length
    },
    anomalies,
    recommendations,
    evidenceQuality: offers.length ? 'observed_offer_data' : 'no_competitor_evidence',
    generatedAt: new Date().toISOString()
  };
}

export function buildMarketWatchSummary(products = []) {
  const analyses = products.map((item) => item?.summary && Array.isArray(item?.anomalies) ? item : analyzeProductMarket(item));
  return {
    products: analyses.length,
    aboveMarket: analyses.filter((item) => item.summary.marketPosition === 'above_market').length,
    highRiskAnomalies: analyses.reduce((sum, item) => sum + item.anomalies.filter((a) => a.severity === 'high').length, 0),
    recommendations: analyses.reduce((sum, item) => sum + item.recommendations.length, 0),
    analyses
  };
}

function normalizeOffers(offers) {
  return (Array.isArray(offers) ? offers : []).map((item) => {
    const price = number(item.price);
    const shippingCost = number(item.shippingCost);
    const referencePrice = number(item.referencePrice || item.listPrice);
    const historicalMax = Math.max(number(item.historicalMaxPrice), number(item.previousPrice), price);
    return {
      seller: String(item.seller ?? item.domain ?? 'Bilinmeyen satıcı'),
      domain: item.domain ?? null,
      url: item.url ?? null,
      price,
      referencePrice,
      previousPrice: number(item.previousPrice),
      historicalMax,
      shippingCost,
      effectivePrice: price + shippingCost,
      observedAt: item.observedAt ?? new Date().toISOString(),
      campaignLabel: item.campaignLabel ?? null,
      stock: item.stock ?? null
    };
  }).filter((item) => item.price > 0);
}

function medianOf(values) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
function number(value) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; }
function round(value) { return Math.round(Number(value) * 100) / 100; }
function format(value, currency) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value || 0)); }
