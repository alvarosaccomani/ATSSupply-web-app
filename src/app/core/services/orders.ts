import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  OrderCreateInput,
  OrderInterface,
  OrderResultsInterface,
  OrderSingleResultInterface,
  OrderUpdateInput,
  PaymentMethod
} from '@interfaces/order';
import { ProductInterface } from '@interfaces/product';

export interface OrderStockDeficitItem {
  prd_uuid: string;
  productName: string;
  requested: number;
  covered: number;
  missing: number;
}

export interface OrderStockDeficitInfo {
  status: 'COVERED' | 'PARTIAL' | 'NO_STOCK';
  totalMissing: number;
  items: OrderStockDeficitItem[];
}

/**
 * Computes FIFO stock coverage for pending delivery orders against physical camera stock.
 */
export function computeOrdersStockDeficit(
  orders: OrderInterface[],
  products: ProductInterface[]
): Record<string, OrderStockDeficitInfo> {
  const result: Record<string, OrderStockDeficitInfo> = {};
  const virtualStock = new Map<string, number>();
  const productNames = new Map<string, string>();

  for (const p of products || []) {
    if (p.prd_uuid) {
      virtualStock.set(p.prd_uuid, Math.max(0, Number(p.prd_currentstock) || 0));
      productNames.set(p.prd_uuid, p.prd_name || 'Producto');
    }
  }

  const pendingOrders = (orders || [])
    .filter((o) => o.ord_status === 'PENDIENTE_DE_ENTREGA')
    .sort((a, b) => {
      const dateA = String(a.ord_scheduleddate || a.ord_orderdate || a.ord_createdat || '');
      const dateB = String(b.ord_scheduleddate || b.ord_orderdate || b.ord_createdat || '');
      return dateA.localeCompare(dateB);
    });

  for (const order of pendingOrders) {
    const items: OrderStockDeficitItem[] = [];
    let totalCovered = 0;
    let totalMissing = 0;

    for (const detail of order.details || []) {
      const requested = Math.max(0, Number(detail.ordd_quantity) || 0);
      const available = virtualStock.get(detail.prd_uuid) ?? 0;
      const covered = Math.min(available, requested);
      const missing = Math.max(0, requested - covered);
      virtualStock.set(detail.prd_uuid, Math.max(0, available - covered));

      totalCovered += covered;
      totalMissing += missing;

      items.push({
        prd_uuid: detail.prd_uuid,
        productName: (detail as any).product?.prd_name || productNames.get(detail.prd_uuid) || 'Producto',
        requested,
        covered,
        missing
      });
    }

    const status: 'COVERED' | 'PARTIAL' | 'NO_STOCK' =
      totalMissing === 0 ? 'COVERED' : totalCovered === 0 ? 'NO_STOCK' : 'PARTIAL';

    result[order.ord_uuid] = {
      status,
      totalMissing,
      items
    };
  }

  return result;
}

export type OrderPeriod = 'day' | 'week' | 'month' | 'year';

export interface OrderFilters {
  status?: string;
  paymentMethod?: PaymentMethod | '';
  cus_uuid?: string;
  usr_uuid_seller?: string;
  usr_uuid_driver?: string;
  period?: OrderPeriod;
  startDate?: string;
  endDate?: string;
  dateField?: 'order' | 'scheduled' | 'delivery';
  scheduledDate?: string;
  scheduledFrom?: string;
  scheduledTo?: string;
  requiresInvoice?: boolean;
  page?: number;
  perPage?: number;
}

/**
 * Formatea el identificador visible de un pedido (#0001) con fallback al UUID corto.
 */
export function formatOrderNumber(order?: { ord_number?: number | null; ord_uuid?: string | null } | null): string {
  if (!order) return '#----';
  if (order.ord_number !== undefined && order.ord_number !== null && Number(order.ord_number) > 0) {
    return `#${String(Number(order.ord_number)).padStart(4, '0')}`;
  }
  if (order.ord_uuid) {
    return `#${order.ord_uuid.substring(0, 8).toUpperCase()}`;
  }
  return '#----';
}

/**
 * Convierte una fecha (o la fecha actual) al formato local YYYY-MM-DD sin corrimiento UTC.
 */
export function getLocalDateYmd(input?: Date | string | null): string {
  if (typeof input === 'string') {
    const match = input.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Devuelve la fecha programada de entrega (YYYY-MM-DD) o, como fallback, la fecha de toma del pedido.
 */
export function extractScheduledDateYmd(order?: {
  ord_scheduleddate?: string | null;
  ord_orderdate?: Date | string | null;
  ord_createdat?: Date | string | null;
} | null): string {
  if (!order) return getLocalDateYmd();
  if (order.ord_scheduleddate) {
    return getLocalDateYmd(order.ord_scheduleddate);
  }
  return getLocalDateYmd(order.ord_orderdate || order.ord_createdat || new Date());
}

/**
 * Formatea YYYY-MM-DD como DD/MM/YYYY para visualización.
 */
export function formatYmdToDisplay(ymd?: string | null): string {
  if (!ymd) return '-';
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return ymd;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

@Injectable({
  providedIn: 'root'
})
export class OrderService {
  constructor(private readonly _http: HttpClient) {}

  /**
   * Obtiene todos los pedidos de una empresa con filtros opcionales y paginación.
   */
  public getOrders(
    cmp_uuid: string,
    filters?: OrderFilters | number,
    perPage?: number
  ): Observable<OrderResultsInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let url = `${environment.apiUrl}orders/${cmp_uuid}`;
    let params = new HttpParams();

    if (typeof filters === 'number') {
      const page = filters;
      url += `/${page}`;
      if (perPage) {
        url += `/${perPage}`;
      }
    } else if (filters && typeof filters === 'object') {
      if (filters.status) params = params.set('status', filters.status);
      if (filters.paymentMethod) params = params.set('paymentMethod', filters.paymentMethod);
      if (filters.cus_uuid) params = params.set('cus_uuid', filters.cus_uuid);
      if (filters.usr_uuid_seller) params = params.set('usr_uuid_seller', filters.usr_uuid_seller);
      if (filters.usr_uuid_driver) params = params.set('usr_uuid_driver', filters.usr_uuid_driver);
      if (filters.period) params = params.set('period', filters.period);
      if (filters.startDate) params = params.set('startDate', filters.startDate);
      if (filters.endDate) params = params.set('endDate', filters.endDate);
      if (filters.dateField) params = params.set('dateField', filters.dateField);
      if (filters.scheduledDate) params = params.set('scheduledDate', filters.scheduledDate);
      if (filters.scheduledFrom) params = params.set('scheduledFrom', filters.scheduledFrom);
      if (filters.scheduledTo) params = params.set('scheduledTo', filters.scheduledTo);
      if (filters.requiresInvoice !== undefined) {
        params = params.set('requiresInvoice', String(filters.requiresInvoice));
      }
      if (filters.page) params = params.set('page', filters.page.toString());
      if (filters.perPage) params = params.set('perPage', filters.perPage.toString());
    }

    return this._http.get<OrderResultsInterface>(url, { headers, params });
  }

  /**
   * Obtiene el detalle completo de un pedido incluyendo sus ítems.
   */
  public getOrderById(
    cmp_uuid: string,
    ord_uuid: string
  ): Observable<OrderSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<OrderSingleResultInterface>(
      `${environment.apiUrl}order/${cmp_uuid}/${ord_uuid}`,
      { headers }
    );
  }

  /**
   * Registra un nuevo pedido con sus detalles e impacta el stock/kardex en PostgreSQL.
   */
  public saveOrder(order: OrderCreateInput): Observable<OrderSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<OrderSingleResultInterface>(
      `${environment.apiUrl}order`,
      order,
      { headers }
    );
  }

  /**
   * Actualiza los datos o el estado de un pedido.
   */
  public updateOrder(
    cmp_uuid: string,
    ord_uuid: string,
    order: Partial<OrderInterface> | OrderUpdateInput
  ): Observable<OrderSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<OrderSingleResultInterface>(
      `${environment.apiUrl}order/${cmp_uuid}/${ord_uuid}`,
      order,
      { headers }
    );
  }

  /**
   * Asigna o reasigna un chofer a uno o varios pedidos.
   */
  public assignDriverToOrders(
    cmp_uuid: string,
    ord_uuids: string[],
    usr_uuid_driver: string | null
  ): Observable<any> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<any>(
      `${environment.apiUrl}orders/assign-driver`,
      { cmp_uuid, ord_uuids, usr_uuid_driver },
      { headers }
    );
  }

  /**
   * Allows the authenticated driver to claim an unassigned order.
   */
  public claimOrder(
    cmp_uuid: string,
    ord_uuid: string
  ): Observable<OrderSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<OrderSingleResultInterface>(
      `${environment.apiUrl}order/${cmp_uuid}/${ord_uuid}/claim`,
      {},
      { headers }
    );
  }

  /**
   * Allows the authenticated driver to release an assigned order.
   */
  public releaseOrder(
    cmp_uuid: string,
    ord_uuid: string
  ): Observable<OrderSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<OrderSingleResultInterface>(
      `${environment.apiUrl}order/${cmp_uuid}/${ord_uuid}/release`,
      {},
      { headers }
    );
  }

  /**
   * Elimina un pedido no entregado.
   */
  public deleteOrder(cmp_uuid: string, ord_uuid: string): Observable<any> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<any>(
      `${environment.apiUrl}order/${cmp_uuid}/${ord_uuid}`,
      { headers }
    );
  }
}
