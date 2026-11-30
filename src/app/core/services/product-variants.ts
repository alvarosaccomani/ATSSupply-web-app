import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ProductVariantInterface,
  ProductVariantResultsInterface,
  ProductVariantSingleResultInterface
} from '@interfaces/product-variant';

export interface ProductVariantListResponse {
  success: boolean;
  message?: string;
  data: ProductVariantInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductVariantsService {
  constructor(private readonly _http: HttpClient) {}

  public getVariantsByProduct(
    cmp_uuid: string,
    prd_uuid: string
  ): Observable<ProductVariantListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductVariantListResponse>(
      `${environment.apiUrl}product-variant/product/${cmp_uuid}/${prd_uuid}`,
      { headers }
    );
  }

  public getVariants(
    cmp_uuid: string,
    page?: number,
    perPage?: number
  ): Observable<ProductVariantResultsInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let url = `${environment.apiUrl}product-variants/${cmp_uuid}`;
    if (page) {
      url += `/${page}`;
      if (perPage) {
        url += `/${perPage}`;
      }
    }
    return this._http.get<ProductVariantResultsInterface>(url, { headers });
  }

  public getVariantById(
    cmp_uuid: string,
    prdv_uuid: string
  ): Observable<ProductVariantSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ProductVariantSingleResultInterface>(
      `${environment.apiUrl}product-variant/${cmp_uuid}/${prdv_uuid}`,
      { headers }
    );
  }

  public createVariant(
    variant: Partial<ProductVariantInterface>
  ): Observable<ProductVariantSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<ProductVariantSingleResultInterface>(
      `${environment.apiUrl}product-variant`,
      variant,
      { headers }
    );
  }

  public updateVariant(
    cmp_uuid: string,
    prdv_uuid: string,
    variant: Partial<ProductVariantInterface>
  ): Observable<ProductVariantSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<ProductVariantSingleResultInterface>(
      `${environment.apiUrl}product-variant/${cmp_uuid}/${prdv_uuid}`,
      variant,
      { headers }
    );
  }

  public deleteVariant(
    cmp_uuid: string,
    prdv_uuid: string
  ): Observable<{ success: boolean; message?: string }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message?: string }>(
      `${environment.apiUrl}product-variant/${cmp_uuid}/${prdv_uuid}`,
      { headers }
    );
  }
}
