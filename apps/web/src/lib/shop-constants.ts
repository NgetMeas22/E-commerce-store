export const PRICE_RANGES = [
  { key: '0-75', label: 'Under $75', min: 0, max: 7500 },
  { key: '75-150', label: '$75 – $150', min: 7500, max: 15000 },
  { key: '150-300', label: '$150 – $300', min: 15000, max: 30000 },
  { key: '300-', label: '$300 & up', min: 30000, max: undefined },
] as const;

export const SORTS = [
  { key: 'featured', label: 'Featured' },
  { key: 'newest', label: 'Newest' },
  { key: 'price-asc', label: 'Price: low to high' },
  { key: 'price-desc', label: 'Price: high to low' },
  { key: 'rating', label: 'Top rated' },
] as const;
