import { CompanySettingInterface } from '@interfaces/company-setting';

export type DefaultCompanySettingTemplate = Omit<CompanySettingInterface, 'cmp_uuid' | 'cmps_uuid' | 'cmps_createdat' | 'cmps_updatedat'>;

export const DEFAULT_COMPANY_SETTINGS: DefaultCompanySettingTemplate[] = [
  {
    cmps_key: 'STOCK_DEDUCTION_MODE',
    cmps_parameter: 'Modo de Descuento de Stock',
    cmps_description: 'Define si el stock sale de cámara al cargar la camioneta (ON_TRUCK_LOAD) o al momento de entregar cada pedido (ON_DELIVERY).',
    cmps_value: 'ON_DELIVERY',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'ON_DELIVERY,ON_TRUCK_LOAD',
    cmps_group: 'OPERACIONES'
  },
  {
    cmps_key: 'DRIVER_ASSIGNMENT_MODE',
    cmps_parameter: 'Modo de Asignación de Choferes',
    cmps_description: 'Define cómo se asignan los pedidos a los choferes: solo administración (ADMIN_ONLY), auto-asignación por el chofer (DRIVER_SELF_CLAIM) o ambos modos habilitados (BOTH).',
    cmps_value: 'ADMIN_ONLY',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'ADMIN_ONLY,DRIVER_SELF_CLAIM,BOTH',
    cmps_group: 'OPERACIONES'
  },
  {
    cmps_key: 'ALLOW_NEGATIVE_STOCK',
    cmps_parameter: 'Permitir Venta con Stock Negativo',
    cmps_description: 'Habilita o bloquea la emisión de pedidos cuando no hay existencia física registrada en cámara.',
    cmps_value: 'false',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'OPERACIONES'
  },
  {
    cmps_key: 'SELLER_COMMISSION_FIXED_MODE',
    cmps_parameter: 'Modo de Comisión Fija por Artículo',
    cmps_description: 'Define dónde se configura la comisión fija por unidad para vendedores: única por producto (BY_PRODUCT) o personalizada por vendedor y producto (BY_SELLER_PRODUCT).',
    cmps_value: 'BY_PRODUCT',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'BY_PRODUCT,BY_SELLER_PRODUCT',
    cmps_group: 'OPERACIONES'
  },
  {
    cmps_key: 'DEFAULT_PRICE_TIER',
    cmps_parameter: 'Lista de Precios Predeterminada',
    cmps_description: 'Categoría de precio sugerida al dar de alta nuevos clientes (ej: Categoría A / Mostrador).',
    cmps_value: 'A',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'A,B,C',
    cmps_group: 'FACTURACION'
  },
  {
    cmps_key: 'INVOICE_POINT_OF_SALE',
    cmps_parameter: 'Punto de Venta Predeterminado',
    cmps_description: 'Número de punto de venta fiscal/operativo asignado a la empresa para emisión de comprobantes.',
    cmps_value: '1',
    cmps_datatype: 'integer',
    dtp_uuid: 'a7e15110-814e-4a3c-a97e-a2a24248757b',
    cmps_options: null,
    cmps_group: 'FACTURACION'
  },
  {
    cmps_key: 'TICKET_FOOTER_NOTE',
    cmps_parameter: 'Leyenda al Pie del Ticket / Remito',
    cmps_description: 'Texto legal o de cortesía que se imprime al final de los comprobantes y remitos de entrega.',
    cmps_value: 'Gracias por su compra. Conserve su comprobante.',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: null,
    cmps_group: 'IMPRESION'
  },
  {
    cmps_key: 'AUTO_PRINT_TICKET',
    cmps_parameter: 'Impresión Automática de Pedidos',
    cmps_description: 'Dispara automáticamente el diálogo de impresión al confirmar un pedido en el POS.',
    cmps_value: 'false',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'IMPRESION'
  },
  {
    cmps_key: 'NOTIFY_LOW_STOCK',
    cmps_parameter: 'Notificar Alerta de Stock Bajo',
    cmps_description: 'Muestra alertas en el dashboard cuando un producto terminado alcanza su umbral mínimo de stock.',
    cmps_value: 'true',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'NOTIFICACIONES'
  },
  {
    cmps_key: 'ENABLE_PRODUCTION_MODULE',
    cmps_parameter: 'Módulo de Producción',
    cmps_description: 'Habilita órdenes de producción, recetas BOM y gestión de máquinas.',
    cmps_value: 'true',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'MODULOS'
  },
  {
    cmps_key: 'ENABLE_MANUFACTURING_COSTING',
    cmps_parameter: 'Módulo de Costeo Industrial',
    cmps_description: 'Activa la ruta de operaciones, cálculo de horas máquina y escandallo de costos.',
    cmps_value: 'false',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'MODULOS'
  },
  {
    cmps_key: 'ENABLE_PRODUCT_VARIANTS',
    cmps_parameter: 'Módulo de Variantes de Producto',
    cmps_description: 'Permite gestionar variantes físicas (color, tamaño, terminación) y stock por variante.',
    cmps_value: 'false',
    cmps_datatype: 'boolean',
    dtp_uuid: 'c41b4853-bb62-4889-8866-d77c99689f1f',
    cmps_options: 'true,false',
    cmps_group: 'MODULOS'
  },
  {
    cmps_key: 'PRODUCT_SALES_MODE',
    cmps_parameter: 'Modalidad de Venta de Artículos',
    cmps_description: 'Define si en la toma de pedidos se venden productos base directos (PRODUCT) o presentaciones/variantes específicas (VARIANT).',
    cmps_value: 'PRODUCT',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'PRODUCT,VARIANT',
    cmps_group: 'VENTAS'
  },
  {
    cmps_key: 'CURRENCY_DECIMALS',
    cmps_parameter: 'Cantidad de Decimales en Moneda',
    cmps_description: 'Define la cantidad de decimales a mostrar en costos, subtotales y precios (0, 2 o 4).',
    cmps_value: '2',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: '0,2,4',
    cmps_group: 'VENTAS'
  },
  {
    cmps_key: 'CURRENCY_ROUNDING_MODE',
    cmps_parameter: 'Modo de Redondeo en Moneda',
    cmps_description: 'Define cómo se redondean los importes: HALF_UP (estándar), CEIL (arriba), FLOOR (abajo), TRUNC (truncar).',
    cmps_value: 'HALF_UP',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: 'HALF_UP,CEIL,FLOOR,TRUNC',
    cmps_group: 'VENTAS'
  },
  {
    cmps_key: 'ENABLED_DELIVERY_MODES',
    cmps_parameter: 'Modalidades de Entrega Habilitadas',
    cmps_description: 'Modalidades disponibles separadas por coma: REPARTO_PROPIO, CORREO, RETIRO_LOCAL.',
    cmps_value: 'REPARTO_PROPIO',
    cmps_datatype: 'string',
    dtp_uuid: '680fd25d-d138-408a-8929-693893c0e722',
    cmps_options: '',
    cmps_group: 'VENTAS'
  }
];
