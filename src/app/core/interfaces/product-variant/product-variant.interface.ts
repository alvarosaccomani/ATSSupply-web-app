import { ProductInterface } from '@interfaces/product';

export interface ProductVariantInterface {
  cmp_uuid: string;
  prdv_uuid: string;
  prd_uuid: string;
  prdv_sku: string | null;
  prdv_color: string | null;
  prdv_size: string | null;
  prdv_finish: string | null;
  prdv_active: boolean;
  prdv_createdat?: Date | string;
  prdv_updatedat?: Date | string;
  product?: ProductInterface;
}
