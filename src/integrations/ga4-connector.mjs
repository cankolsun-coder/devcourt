export class Ga4DataConnector {
  constructor({ propertyId = process.env.DEVCOURT_GA4_PROPERTY_ID, accessToken = process.env.DEVCOURT_GA4_ACCESS_TOKEN } = {}) {
    this.propertyId = propertyId ? String(propertyId).replace(/^properties\//, '') : null;
    this.accessToken = accessToken || null;
  }

  status() {
    return {
      configured: Boolean(this.propertyId && this.accessToken),
      propertyId: this.propertyId,
      accessTokenConfigured: Boolean(this.accessToken),
      readOnly: true,
      scope: 'analytics.readonly'
    };
  }

  async runReport({ dateRanges = [{ startDate: '7daysAgo', endDate: 'today' }], dimensions = ['date'], metrics = ['sessions', 'totalUsers', 'conversions'] } = {}) {
    if (!this.propertyId || !this.accessToken) throw new Error('GA4 connector is not configured. Set DEVCOURT_GA4_PROPERTY_ID and DEVCOURT_GA4_ACCESS_TOKEN.');
    const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(this.propertyId)}:runReport`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        dateRanges,
        dimensions: dimensions.map((name) => ({ name })),
        metrics: metrics.map((name) => ({ name })),
        keepEmptyRows: false,
        limit: 1000
      })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error?.message || `GA4 Data API failed (${response.status})`);
    return { propertyId: this.propertyId, dimensionHeaders: payload.dimensionHeaders ?? [], metricHeaders: payload.metricHeaders ?? [], rows: payload.rows ?? [], rowCount: payload.rowCount ?? 0 };
  }
}
