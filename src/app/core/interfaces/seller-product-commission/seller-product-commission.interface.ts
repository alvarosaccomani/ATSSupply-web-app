export type SellerCommissionFixedMode = 'BY_PRODUCT' | 'BY_SELLER_PRODUCT';

export interface SellerProductCommissionProductSummary {
  prd_uuid: string;
  prd_code?: string | null;
  prd_name: string;
  prd_type?: string;
  prd_sellercommission?: number;
}

export interface SellerProductCommissionInterface {
  cmp_uuid: string;
  usr_uuid: string;
  prd_uuid: string;
  slrprd_commissionamount: number;
  slrprd_createdat?: string;
  slrprd_updatedat?: string;
  product?: SellerProductCommissionProductSummary;
}

export interface SellerProductCommissionInput {
  prd_uuid: string;
  slrprd_commissionamount: number | null;
}
