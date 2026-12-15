import { Pipe, PipeTransform } from '@angular/core';

export type RoundingMode = 'HALF_UP' | 'CEIL' | 'FLOOR' | 'TRUNC';

@Pipe({
  name: 'companyCurrency',
  standalone: true
})
export class CompanyCurrencyPipe implements PipeTransform {
  public transform(
    value: number | string | null | undefined,
    decimals: number = 2,
    roundingMode: RoundingMode = 'HALF_UP'
  ): string {
    const num = Number(value);
    if (isNaN(num)) {
      return '$0.00';
    }

    const safeDecimals = Math.max(0, Math.min(4, Math.floor(decimals)));
    const factor = Math.pow(10, safeDecimals);
    let rounded: number;

    switch (roundingMode) {
      case 'CEIL':
        rounded = Math.ceil(num * factor) / factor;
        break;
      case 'FLOOR':
        rounded = Math.floor(num * factor) / factor;
        break;
      case 'TRUNC':
        rounded = Math.trunc(num * factor) / factor;
        break;
      case 'HALF_UP':
      default:
        rounded = Math.round(num * factor) / factor;
        break;
    }

    return `$${rounded.toFixed(safeDecimals)}`;
  }
}
