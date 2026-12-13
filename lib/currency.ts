export function formatCurrency(value: number, currency = 'INR') {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value) || 0)
}

/** Share one formatter across a menu and leave whole prices free of trailing zeros. */
export function menuPriceFormatter(currency = 'INR') {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
    style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2,
  })
}
