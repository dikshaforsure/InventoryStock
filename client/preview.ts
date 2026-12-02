export function preview(mode: 'cartons' | 'units', cartons: string, loose: string, packSize: number) {
  const operands = mode === 'cartons' ? [cartons, loose] : [loose];
  if (operands.every(value => value === '')) return null;
  if (operands.some(value => value !== '' && !/^\d+$/.test(value))) return null;
  const quantity = (mode === 'cartons' ? Number(cartons) * packSize : 0) + Number(loose);
  return Number.isSafeInteger(quantity) ? quantity : null;
}
