import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ProductCostingInterface,
  ProductCostingSingleResultInterface,
  CostCalculationResult
} from '@interfaces/product-costing';

export interface ProductCostingListResponse {
  success: boolean;
  message?: string;
  data: ProductCostingInterface[];
}

export interface CalculateCostingResponse {
  success: boolean;
  message?: string;
  data: CostCalculationResult;
}

@Injectable({
  providedIn: 'root'
})
export class ProductCostingService {
  constructor(private readonly _http: HttpClient) {}

  /**
   * Dispara el cálculo automático del escandallo industrial consolidado.
   */
  public calculateCosting(
    cmp_uuid: string,
    prd_uuid: string,
    prdv_uuid?: string | null
  ): Observable<CalculateCostingResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<CalculateCostingResponse>(
      `${environment.apiUrl}product-costing/calculate`,
      { cmp_uuid, prd_uuid, prdv_uuid },
      { headers }
    );
  }

  /**
   * Obtiene la ficha de costeo consolidada de un producto o variante.
   */
  public getCostingByProduct(
    cmp_uuid: string,
    prd_uuid: string,
    prdv_uuid?: string | null
  ): Observable<ProductCostingSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let url = `${environment.apiUrl}product-costing/product/${cmp_uuid}/${prd_uuid}`;
    if (prdv_uuid) {
      url += `?prdv_uuid=${prdv_uuid}`;
    }
    return this._http.get<ProductCostingSingleResultInterface>(url, { headers });
  }

  /**
   * Lista todas las fichas de costeo de la empresa.
   */
  public getAllCostings(cmp_uuid: string): Observable<ProductCostingListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductCostingListResponse>(
      `${environment.apiUrl}product-costings/${cmp_uuid}`,
      { headers }
    );
  }

  /**
   * Elimina una ficha de costeo por su UUID.
   */
  public deleteCosting(
    cmp_uuid: string,
    prdc_uuid: string
  ): Observable<{ success: boolean; message?: string }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message?: string }>(
      `${environment.apiUrl}product-costing/${cmp_uuid}/${prdc_uuid}`,
      { headers }
    );
  }
}
