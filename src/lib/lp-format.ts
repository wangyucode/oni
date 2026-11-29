const ZERO_THRESHOLD = 1e-9;

export function formatNumber(value: number, signed = false, digits = 6) {
  const rounded = Math.abs(value) < ZERO_THRESHOLD ? 0 : Number(value.toFixed(digits));
  return `${signed && rounded > 0 ? '+' : ''}${rounded}`;
}

function compact(value: number) {
  return formatNumber(value, true, Math.abs(value) >= 10 ? 1 : 2);
}

function formatScaled(value: number, scales: { threshold: number; divisor: number; unit: string }[]) {
  if (Math.abs(value) < ZERO_THRESHOLD) return `0 ${scales[0].unit}`;
  let index = 0;
  while (index + 1 < scales.length && Math.abs(value) >= scales[index + 1].threshold) index++;
  let scaled = value / scales[index].divisor;
  if (index + 1 < scales.length && Math.abs(Number(compact(scaled))) >= 1000) {
    index++;
    scaled = value / scales[index].divisor;
  }
  return `${compact(scaled)} ${scales[index].unit}`;
}

export function formatMass(value: number) {
  if (Math.abs(value) < ZERO_THRESHOLD) return '0 g';
  return formatScaled(value, [
    { threshold: 0, divisor: 0.001, unit: 'mg' },
    { threshold: 1, divisor: 1, unit: 'g' },
    { threshold: 1000, divisor: 1000, unit: 'kg' },
    { threshold: 1e6, divisor: 1e6, unit: 't' },
  ]);
}

export function formatPower(value: number) {
  return formatScaled(value, [
    { threshold: 0, divisor: 1, unit: 'W' },
    { threshold: 1000, divisor: 1000, unit: 'kW' },
  ]);
}

export function formatHeat(value: number) {
  if (Math.abs(value) < ZERO_THRESHOLD) return '0 kDTU';
  return formatScaled(value, [
    { threshold: 0, divisor: 0.001, unit: 'DTU' },
    { threshold: 1, divisor: 1, unit: 'kDTU' },
    { threshold: 1000, divisor: 1000, unit: 'MDTU' },
  ]);
}

export function formatCalories(value: number) {
  return `${compact(value)} kcal`;
}

export function formatCount(value: number) {
  return `${compact(value)} 个`;
}

export function formatSolvedCount(value: number, digits: 1 | 2 = 2) {
  if (Math.abs(value) < ZERO_THRESHOLD) return '0';
  if (value > 0 && value < 0.005) return '<0.01';
  if (digits === 1 && value > 0 && Number(value.toFixed(1)) === 0) return formatNumber(value, false, 2);
  return formatNumber(value, false, digits);
}
