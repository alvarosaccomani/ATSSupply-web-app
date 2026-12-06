import { ProductPriceInterface } from '../product-price/product-price.interface';
import { PriceTierInterface } from '../price-tier/price-tier.interface';

export type ProductType = 'FINISHED' | 'SUPPLY';

export interface ProductPriceWithTier extends ProductPriceInterface {
  priceTier?: PriceTierInterface;
}

export interface ProductInterface {
  cmp_uuid: string;
  prd_uuid: string;
  prd_code?: string | null;
  prd_name: string;
  prd_type: ProductType | string;
  prd_unitlabel: string;
  prd_weightorvolume?: number | null;
  prd_currentstock: number;
  prd_reservedstock?: number;
  prd_availablestock?: number;
  prd_shortfall?: number;
  prd_is_low_stock?: boolean;
  prd_minstockalert: number;
  prd_sellercommission?: number;
  prd_active: boolean;
  prd_createdat?: Date | string;
  prd_updatedat?: Date | string;
  prices?: ProductPriceWithTier[];
}
