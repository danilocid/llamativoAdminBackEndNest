/**
 * Formas de las respuestas de la API REST de WooCommerce (`/wp-json/wc/v3`)
 * que usa la app. Solo se declaran los campos que se leen.
 */

export interface CategoriaWoo {
  id: number;
  name: string;
}

/** Producto (GET /products) */
export interface ProductoWoo {
  id: number;
  name: string;
  slug?: string;
  permalink?: string;
  type?: string;
  status?: string;
  description?: string;
  short_description?: string;
  sku: string;
  /** WooCommerce entrega los precios como texto */
  price: string;
  regular_price?: string;
  sale_price?: string;
  on_sale?: boolean;
  purchasable?: boolean;
  manage_stock: boolean;
  stock_quantity: number | null;
  stock_status?: string;
  weight?: string;
  dimensions?: unknown;
  categories?: CategoriaWoo[];
  tags?: unknown[];
  images?: unknown[];
  attributes?: unknown[];
  variations?: number[];
}
