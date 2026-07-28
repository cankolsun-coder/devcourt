export const COMMERCE_CAPABILITIES = Object.freeze([
  capability('catalog', 'Ürün kataloğu', ['product', 'products', 'catalog', 'allproducts'], ['product', 'catalog']),
  capability('search', 'Arama', ['search', 'arama'], ['search']),
  capability('cart', 'Sepet', ['cart', 'basket', 'sepet'], ['cart', 'basket']),
  capability('checkout', 'Checkout', ['checkout', 'payment', 'iyzico'], ['checkout', 'payment']),
  capability('orders', 'Sipariş yaşam döngüsü', ['order', 'orders', 'siparis'], ['order']),
  capability('inventory', 'Stok yönetimi', ['inventory', 'stock', 'stok'], ['inventory', 'stock']),
  capability('shipping', 'Kargo ve takip', ['shipping', 'shipment', 'cargo', 'kargo', 'dhl'], ['shipping', 'shipment', 'cargo']),
  capability('returns', 'İade ve para iadesi', ['return', 'refund', 'iade'], ['return', 'refund']),
  capability('auth', 'Üyelik ve oturum', ['auth', 'login', 'register', 'profile'], ['auth', 'login', 'profile']),
  capability('crm', 'CRM olayları ve segmentler', ['crm', 'brevo', 'segment', 'customer-event'], ['crm', 'brevo', 'segment']),
  capability('campaigns', 'Kampanya ve kuponlar', ['campaign', 'coupon', 'discount', 'kampanya', 'kupon'], ['campaign', 'coupon', 'discount']),
  capability('email', 'İşlemsel e-posta', ['email', 'mail', 'brevo', 'notification'], ['email', 'mail', 'notification']),
  capability('analytics', 'Analitik ve dönüşüm olayları', ['analytics', 'gtag', 'ga4', 'conversion'], ['analytics', 'gtag', 'conversion']),
  capability('observability', 'Gözlemlenebilirlik', ['sentry', 'logging', 'monitoring', 'observability'], ['sentry', 'monitoring', 'observability'])
]);

function capability(id, name, implementationTerms, testTerms) {
  return { id, name, implementationTerms, testTerms };
}
