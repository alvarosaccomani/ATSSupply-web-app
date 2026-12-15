export type CostParameterCategory = 'ENERGY' | 'RAW_MATERIAL' | 'LABOR' | 'PACKAGING' | 'SHIPPING' | 'OVERHEAD';

export interface CostParameterInterface {
  cmp_uuid: string;
  cmpc_uuid: string;
  cmpc_key: string;
  cmpc_label: string;
  cmpc_category: CostParameterCategory | string;
  cmpc_value: number;
  cmpc_unit: string | null;
  cmpc_active: boolean;
  cmpc_createdat?: Date | string;
  cmpc_updatedat?: Date | string;
}
