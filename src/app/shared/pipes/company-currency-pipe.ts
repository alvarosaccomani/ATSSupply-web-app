import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'companyCurrency',
})
export class CompanyCurrencyPipe implements PipeTransform {
  transform(value: unknown, ...args: unknown[]): unknown {
    return null;
  }
}
