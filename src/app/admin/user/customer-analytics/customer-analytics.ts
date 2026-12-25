import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CompanyContextService } from '@services/company-context';
import { CustomerService } from '@services/customers';
import { OrderService, formatYmdToDisplay } from '@services/orders';
import { CustomerInterface } from '@interfaces/customer';
import { OrderInterface } from '@interfaces/order';

export type ActivityStatus = 'ACTIVE' | 'AT_RISK' | 'INACTIVE';

export interface CustomerAnalyticsRow {
  cus_uuid: string;
  name: string;
  address: string;
  phone: string;
  orderCount: number;
  totalSpent: number;
  lastOrderDateYmd: string;
  lastOrderDisplay: string;
  daysSinceLastOrder: number | null;
  avgFrequencyDays: number | null;
  topPaymentMethod: string;
  activityStatus: ActivityStatus;
}

@Component({
  selector: 'app-customer-analytics',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './customer-analytics.html',
  styleUrl: './customer-analytics.scss'
})
export class CustomerAnalytics {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _customerService = inject(CustomerService);
  private readonly _orderService = inject(OrderService);

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly searchTerm = signal<string>('');
  readonly statusFilter = signal<'ALL' | ActivityStatus>('ALL');
  readonly rows = signal<CustomerAnalyticsRow[]>([]);

  readonly filteredRows = computed<CustomerAnalyticsRow[]>(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    return this.rows().filter((r) => {
      if (status !== 'ALL' && r.activityStatus !== status) return false;
      if (term) {
        return (
          r.name.toLowerCase().includes(term) ||
          r.address.toLowerCase().includes(term) ||
          r.phone.toLowerCase().includes(term)
        );
      }
      return true;
    });
  });

  readonly summary = computed(() => {
    const all = this.rows();
    return {
      total: all.length,
      active: all.filter((r) => r.activityStatus === 'ACTIVE').length,
      atRisk: all.filter((r) => r.activityStatus === 'AT_RISK').length,
      inactive: all.filter((r) => r.activityStatus === 'INACTIVE').length
    };
  });

  readonly topZones = computed(() => {
    const zoneMap = new Map<string, { zone: string; total: number; orders: number }>();
    for (const r of this.rows()) {
      if (r.orderCount === 0) continue;
      const parts = r.address.split(',');
      const zone = (parts.length > 1 ? parts[parts.length - 1] : r.address || 'Sin zona').trim() || 'Sin zona';
      const existing = zoneMap.get(zone);
      if (existing) {
        existing.total += r.totalSpent;
        existing.orders += r.orderCount;
      } else {
        zoneMap.set(zone, { zone, total: r.totalSpent, orders: r.orderCount });
      }
    }
    return Array.from(zoneMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);
  });

  constructor() {
    effect(() => {
      const company = this._companyContext.activeCompany();
      if (company?.cmp_uuid) {
        untracked(() => this.loadAnalytics(company.cmp_uuid));
      } else {
        this.rows.set([]);
      }
    });
  }

  public loadAnalytics(cmp_uuid: string): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    forkJoin({
      customersRes: this._customerService.getCustomers(cmp_uuid).pipe(catchError(() => of(null))),
      ordersRes: this._orderService.getOrders(cmp_uuid).pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ customersRes, ordersRes }) => {
        this.isLoading.set(false);
        const customers: CustomerInterface[] = Array.isArray(customersRes?.data)
          ? customersRes.data
          : [];
        const orders: OrderInterface[] = Array.isArray(ordersRes?.data) ? ordersRes.data : [];

        const ordersByCustomer = new Map<string, OrderInterface[]>();
        for (const ord of orders) {
          if (ord.ord_status === 'CANCELADO' || !ord.cus_uuid) continue;
          const list = ordersByCustomer.get(ord.cus_uuid) || [];
          list.push(ord);
          ordersByCustomer.set(ord.cus_uuid, list);
        }

        const result: CustomerAnalyticsRow[] = customers.map((c) => {
          const custOrders = (ordersByCustomer.get(c.cus_uuid) || []).sort((a, b) =>
            String(a.ord_orderdate || '').localeCompare(String(b.ord_orderdate || ''))
          );

          const orderCount = custOrders.length;
          const totalSpent = custOrders.reduce(
            (sum, o) => sum + (Number(o.ord_totalamount) || 0),
            0
          );

          const lastOrder = orderCount > 0 ? custOrders[orderCount - 1] : null;
          const lastOrderDateYmd = lastOrder
            ? String(lastOrder.ord_deliverydate || lastOrder.ord_orderdate || '').slice(0, 10)
            : '';
          const lastOrderDisplay = lastOrderDateYmd ? formatYmdToDisplay(lastOrderDateYmd) : 'Sin compras';
          const daysSinceLastOrder = lastOrderDateYmd
            ? this._daysBetweenToday(lastOrderDateYmd)
            : null;

          let avgFrequencyDays: number | null = null;
          if (orderCount >= 2) {
            const firstYmd = String(custOrders[0].ord_orderdate || '').slice(0, 10);
            if (firstYmd && lastOrderDateYmd) {
              const spanDays = this._daysBetween(firstYmd, lastOrderDateYmd);
              avgFrequencyDays = Math.max(1, Math.round(spanDays / (orderCount - 1)));
            }
          }

          const payCount = new Map<string, number>();
          for (const o of custOrders) {
            const method =
              o.ord_status === 'CUENTA_CORRIENTE'
                ? 'CTA. CTE.'
                : o.ord_paymentmethod || 'EFECTIVO';
            payCount.set(method, (payCount.get(method) || 0) + 1);
          }
          let topPaymentMethod = '-';
          let maxPay = 0;
          for (const [m, count] of payCount.entries()) {
            if (count > maxPay) {
              maxPay = count;
              topPaymentMethod = m;
            }
          }

          let activityStatus: ActivityStatus = 'INACTIVE';
          if (daysSinceLastOrder !== null) {
            if (daysSinceLastOrder <= 15) activityStatus = 'ACTIVE';
            else if (daysSinceLastOrder <= 30) activityStatus = 'AT_RISK';
            else activityStatus = 'INACTIVE';
          }

          return {
            cus_uuid: c.cus_uuid,
            name: c.cus_name,
            address: c.cus_address || '',
            phone: c.cus_phone || '',
            orderCount,
            totalSpent,
            lastOrderDateYmd,
            lastOrderDisplay,
            daysSinceLastOrder,
            avgFrequencyDays,
            topPaymentMethod,
            activityStatus
          };
        });

        result.sort((a, b) => b.totalSpent - a.totalSpent);
        this.rows.set(result);
      },
      error: () => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudieron cargar las estadísticas de clientes.');
      }
    });
  }

  private _daysBetweenToday(ymd: string): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 0;
    const [y, m, d] = ymd.split('-').map(Number);
    const refUtc = Date.UTC(y, m - 1, d);
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.floor((todayUtc - refUtc) / 86400000));
  }

  private _daysBetween(startYmd: string, endYmd: string): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(endYmd)) return 0;
    const [y1, m1, d1] = startYmd.split('-').map(Number);
    const [y2, m2, d2] = endYmd.split('-').map(Number);
    return Math.max(0, Math.floor((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000));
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
