import { Pipe, PipeTransform } from '@angular/core';

const formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Rwandan francs as shown in the design: `RF45,000`. */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return value === null || value === undefined || Number.isNaN(value) ? '' : `RF${formatter.format(value)}`;
  }
}
