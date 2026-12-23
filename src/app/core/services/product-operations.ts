import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ProductOperationInterface,
  ProductOperationSingleResultInterface,
  RoutingStepInput
} from '@interfaces/product-operation';

export interface ProductOperationListResponse {
  success: boolean;
  message?: string;
  data: ProductOperationInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductOperationsService {
  constructor(private readonly _http: HttpClient) {}

  public getOperationsByProduct(
    cmp_uuid: string,
    prd_uuid: string
  ): Observable<ProductOperationListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductOperationListResponse>(
      `${environment.apiUrl}product-operation/product/${cmp_uuid}/${prd_uuid}`,
      { headers }
    );
  }

  public getOperationsByVariant(
    cmp_uuid: string,
    prdv_uuid: string
  ): Observable<ProductOperationListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductOperationListResponse>(
      `${environment.apiUrl}product-operation/variant/${cmp_uuid}/${prdv_uuid}`,
      { headers }
    );
  }

  public getOperationById(
    cmp_uuid: string,
    prdo_uuid: string
  ): Observable<ProductOperationSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductOperationSingleResultInterface>(
      `${environment.apiUrl}product-operation/${cmp_uuid}/${prdo_uuid}`,
      { headers }
    );
  }

  public createOperation(
    operation: Partial<ProductOperationInterface>
  ): Observable<ProductOperationSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<ProductOperationSingleResultInterface>(
      `${environment.apiUrl}product-operation`,
      operation,
      { headers }
    );
  }

  public setRoutingSteps(
    cmp_uuid: string,
    prd_uuid: string,
    steps: RoutingStepInput[]
  ): Observable<ProductOperationListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<ProductOperationListResponse>(
      `${environment.apiUrl}product-operation/routing/${cmp_uuid}/${prd_uuid}`,
      { steps },
      { headers }
    );
  }

  public updateOperation(
    cmp_uuid: string,
    prdo_uuid: string,
    operation: Partial<ProductOperationInterface>
  ): Observable<ProductOperationSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<ProductOperationSingleResultInterface>(
      `${environment.apiUrl}product-operation/${cmp_uuid}/${prdo_uuid}`,
      operation,
      { headers }
    );
  }

  public deleteOperation(
    cmp_uuid: string,
    prdo_uuid: string
  ): Observable<{ success: boolean; message?: string }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message?: string }>(
      `${environment.apiUrl}product-operation/${cmp_uuid}/${prdo_uuid}`,
      { headers }
    );
  }
}
