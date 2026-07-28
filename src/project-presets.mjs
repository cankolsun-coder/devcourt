export const COMMERCE_REQUIRED_CAPABILITIES = Object.freeze([
  'catalog', 'search', 'cart', 'checkout', 'orders', 'inventory', 'shipping', 'returns',
  'auth', 'crm', 'campaigns', 'email', 'analytics', 'observability'
]);

export const COMMERCE_CRITICAL_JOURNEYS = Object.freeze([
  journey('browse-to-cart', 'Ürün keşfinden sepete', ['catalog', 'search', 'cart', 'inventory'], ['/', '/allproducts.html', '/cart.html']),
  journey('cart-to-order', 'Sepetten başarılı siparişe', ['cart', 'checkout', 'inventory', 'orders', 'email', 'analytics'], ['/cart.html', '/checkout.html']),
  journey('payment-failure-recovery', 'Ödeme başarısızlığı ve güvenli yeniden deneme', ['checkout', 'orders', 'inventory', 'email', 'observability'], ['/checkout.html']),
  journey('account-order-tracking', 'Hesaptan sipariş ve kargo takibi', ['auth', 'orders', 'shipping'], ['/account/profile.html', '/account/order-detail.html']),
  journey('cancellation-return-refund', 'İptal, iade ve para iadesi yaşam döngüsü', ['auth', 'orders', 'returns', 'inventory', 'email', 'observability'], ['/account/profile.html', '/account/order-detail.html']),
  journey('campaign-conversion', 'Kampanyadan doğru indirimli siparişe', ['campaigns', 'catalog', 'cart', 'checkout', 'orders', 'analytics'], ['/', '/cart.html', '/checkout.html']),
  journey('crm-lifecycle', 'İzinli CRM olayından yaşam döngüsü iletişimine', ['crm', 'email', 'analytics', 'orders', 'auth'], ['/account/profile.html'])
]);

function journey(id, name, requiredCapabilities, requiredRoutes) {
  return { id, name, requiredCapabilities, requiredRoutes, requiredEvidence: [] };
}
