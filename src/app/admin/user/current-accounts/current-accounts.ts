import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CompanyContextService } from '@services/company-context';
import { OrderService, formatOrderNumber, extractScheduledDateYmd, formatYmdToDisplay } from '@services/orders';
import { OrderInterface } from '@interfaces/order';

export interface CurrentAccountMovement {
  ord_uuid: string;
  orderNumber: string;
  dateDisplay: string;
  status: string;
  itemsSummary: string;
  total: number;
}

export interface CustomerCurrentAccount {
  cus_uuid: string;
  customerName: string;
  customerPhone: string;
  totalDebt: number;
  movements: CurrentAccountMovement[];
}

@Component({
  selector: 'app-current-accounts',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './current-accounts.html',
  styleUrl: './current-accounts.scss'
})
export class CurrentAccounts {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _orderService = inject(OrderService);

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly searchTerm = signal<string>('');
  readonly expandedCustomerId = signal<string | null>(null);
  readonly accounts = signal<CustomerCurrentAccount[]>([]);

  readonly filteredAccounts = computed<CustomerCurrentAccount[]>(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const list = this.accounts();
    if (!term) return list;
    return list.filter(
      (acc) =>
        acc.customerName.toLowerCase().includes(term) ||
        acc.customerPhone.toLowerCase().includes(term)
    );
  });

  readonly totalGlobalDebt = computed<number>(() =>
    this.filteredAccounts().reduce((sum, acc) => sum + acc.totalDebt, 0)
  );

  constructor() {
    effect(() => {
      const company = this._companyContext.activeCompany();
      if (company?.cmp_uuid) {
        untracked(() => this.loadCurrentAccounts(company.cmp_uuid));
      } else {
        this.accounts.set([]);
      }
    });
  }

  public loadCurrentAccounts(cmp_uuid: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      ctaCte: this._orderService
        .getOrders(cmp_uuid, { status: 'CUENTA_CORRIENTE' })
        .pipe(catchError(() => of(null))),
      debe: this._orderService
        .getOrders(cmp_uuid, { status: 'ENTREGADO_DEBE' })
        .pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ ctaCte, debe }) => {
        this.isLoading.set(false);
        const allOrders: OrderInterface[] = [
          ...(Array.isArray(ctaCte?.data) ? ctaCte.data : []),
          ...(Array.isArray(debe?.data) ? debe.data : [])
        ];

        const grouped = new Map<string, CustomerCurrentAccount>();

        for (const ord of allOrders) {
          const total = Number(ord.ord_totalamount) || 0;
          if (total <= 0) continue;

          const cusUuid = ord.cus_uuid || 'sin-cliente';
          const customerName = ord.customer?.cus_name || 'Cliente sin nombre';
          const customerPhone = ord.customer?.cus_phone || '';

          const rawDetails = (ord.details || []) as any[];
          const itemsSummary =
            rawDetails.length > 0
              ? rawDetails.map((d: any) => `${d.ordd_quantity}x ${d.product?.prd_name || 'Producto'}`).join(', ')
              : 'Sin detalle';

          const dateYmd = extractScheduledDateYmd(ord);

          const movement: CurrentAccountMovement = {
            ord_uuid: ord.ord_uuid,
            orderNumber: formatOrderNumber(ord),
            dateDisplay: dateYmd ? formatYmdToDisplay(dateYmd) : '-',
            status: ord.ord_status === 'CUENTA_CORRIENTE' ? 'Cuenta Corriente' : 'Entregado Debe',
            itemsSummary,
            total
          };

          const existing = grouped.get(cusUuid);
          if (existing) {
            existing.totalDebt += total;
            existing.movements.push(movement);
          } else {
            grouped.set(cusUuid, {
              cus_uuid: cusUuid,
              customerName,
              customerPhone,
              totalDebt: total,
              movements: [movement]
            });
          }
        }

        const result = Array.from(grouped.values())
          .filter((acc) => acc.totalDebt > 0)
          .sort((a, b) => b.totalDebt - a.totalDebt);

        this.accounts.set(result);
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudieron cargar las cuentas corrientes.');
      }
    });
  }

  public toggleCustomer(cusUuid: string): void {
    this.expandedCustomerId.set(this.expandedCustomerId() === cusUuid ? null : cusUuid);
  }

  public onSearchChange(value: string): void {
    this.searchTerm.set(value);
  }

  public formatMoney(amount: number): string {
    return (
      '$' +
      amount.toLocaleString('es-AR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      })
    );
  }
}
