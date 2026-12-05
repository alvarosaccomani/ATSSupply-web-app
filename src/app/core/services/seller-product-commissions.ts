import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  SellerProductCommissionInput,
  SellerProductCommissionInterface
} from '@interfaces/seller-product-commission';

export interface SellerProductCommissionsResponse {
  success?: boolean;
  message?: string;
  data: SellerProductCommissionInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class SellerProductCommissionsService {
  private readonly _http = inject(HttpClient);
  private readonly _apiUrl = environment.apiUrl;

  /**
   * Fetches custom per-product fixed commissions configured for a seller within a company.
   */
  public getBySeller(
    cmp_uuid: string,
    usr_uuid: string
  ): Observable<SellerProductCommissionsResponse> {
    return this._http.get<SellerProductCommissionsResponse>(
      `${this._apiUrl}seller-product-commissions/${cmp_uuid}/${usr_uuid}`
    );
  }

  /**
   * Replaces/updates custom per-product fixed commissions for a seller within a company.
   */
  public setBySeller(
    cmp_uuid: string,
    usr_uuid: string,
    commissions: SellerProductCommissionInput[]
  ): Observable<SellerProductCommissionsResponse> {
    return this._http.put<SellerProductCommissionsResponse>(
      `${this._apiUrl}seller-product-commissions/${cmp_uuid}/${usr_uuid}`,
      { commissions }
    );
  }
}
