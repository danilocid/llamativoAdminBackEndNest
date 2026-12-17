/**
 * Formas de las respuestas de la API de Mercado Libre que usa la app.
 * Solo se declaran los campos que se leen; la API devuelve muchos más.
 */

/** Respuesta de la API ya desenvuelta: error/estado HTTP y el cuerpo */
export interface RespuestaMl<T> {
  error?: string;
  status?: number;
  data: T | null;
}

/** Atributo de una publicación o variante (p. ej. SELLER_SKU) */
export interface AtributoMl {
  id: string;
  value_name?: string | null;
}

export interface ImagenMl {
  url?: string;
  secure_url?: string;
}

/** Variante de una publicación */
export interface VariacionMl {
  id: number | string;
  price: number;
  available_quantity: number;
  attributes?: AtributoMl[];
  attribute_combinations?: AtributoMl[];
  /** Las variantes no traen estado ni enlace propios */
  status?: string;
  permalink?: string;
}

/** Publicación (GET /items/{id}) */
export interface PublicacionMl {
  id: string;
  title: string;
  price: number;
  available_quantity: number;
  status: string;
  permalink: string;
  attributes?: AtributoMl[];
  variations: VariacionMl[];
  pictures?: ImagenMl[];
  description?: string | null;
  plain_text?: string | null;
  /** Campos pesados que se quitan antes de devolver el listado */
  sale_terms?: unknown;
  shipping?: unknown;
  seller_address?: unknown;
}

/** Listado de publicaciones (GET /users/{id}/items/search) */
export interface ListadoPublicacionesMl {
  results: string[];
  paging?: { total: number; offset?: number; limit?: number };
  /** false cuando hay más publicaciones que las que la API entrega por offset */
  listadoCompleto?: boolean;
  /** Detalle de cada publicación, lo agrega listProducts */
  details?: PublicacionMl[];
  /** Publicaciones que no se pudieron revisar, lo agrega listProducts */
  publicacionesConError?: { id: string; error: string }[];
  error?: string;
  message?: string;
  /** Campos de la búsqueda que listProducts quita antes de responder */
  seller_id?: unknown;
  query?: unknown;
  orders?: unknown;
  available_orders?: unknown;
  filters?: unknown;
  available_filters?: unknown;
  sale_terms?: unknown;
  pictures?: unknown;
}

/** Ítem de una orden */
export interface ItemOrdenMl {
  item?: { id?: string; title?: string; seller_sku?: string | null };
  quantity?: number;
  unit_price?: number;
  sale_fee?: number;
}

/** Orden de venta (GET /orders/search) */
export interface OrdenMl {
  id: number;
  status: string;
  date_created: string;
  total_amount?: number;
  currency_id?: string;
  buyer?: {
    nickname?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
  };
  /** En /orders/search trae el id; listSales lo reemplaza por el detalle del envío */
  shipping?: { id?: number | string } & Record<string, unknown>;
  order_items?: ItemOrdenMl[];
  /** Campos que listSales quita antes de responder */
  payments?: unknown;
  fulfilled?: unknown;
  taxes?: unknown;
  expiration_date?: unknown;
  order_request?: unknown;
  feedback?: unknown;
}

/** Búsqueda de órdenes (GET /orders/search) */
export interface BusquedaOrdenesMl {
  results?: OrdenMl[];
  paging?: { total?: number };
  error?: string;
  message?: string;
}

/** Envío (GET /shipments/{id}) */
export interface EnvioMl {
  shipping_option?: { list_cost?: number | null };
}

/** Producto de una orden guardado en `detalles_ventas_ml.productos` (JSON) */
export interface ProductoVentaMl {
  id_ml: string;
  sku: string;
  titulo: string;
  cantidad: number;
  precio: number;
}
