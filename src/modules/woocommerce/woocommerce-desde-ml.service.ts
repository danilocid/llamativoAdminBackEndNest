import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WoocommerceApiService } from './woocommerce-api.service';
import { normalizeTitle } from './woocommerce.utils';
import { Products } from '../products/entities/products.entity';
import { MercadoLibreService } from '../mercado-libre/mercado-libre.service';
import { Notification } from '../notifications/entities/notification.entity';
import { ImagenMl, PublicacionMl } from '../mercado-libre/mercado-libre.types';
import { CategoriaWoo, ProductoWoo } from './woocommerce.types';

/** Datos de una publicación de ML con los que se crea el producto en Woo */
interface CandidatoWooDesdeMl {
  sku: string;
  title: string;
  stock: number;
  description: string | null;
  ml_permalink: string | null;
  images: ImagenMl[];
}

/** Resultado por publicación de la creación en Woo */
export interface ResultadoCreacionWoo {
  created: boolean;
  reason?: 'already_exists';
  sku: string;
  db_id: number;
  woo_id: number;
  woo_permalink: string | null;
  ml_id: string;
  ml_title: string;
}

/**
 * Crea en WooCommerce los productos publicados en Mercado Libre que la tienda
 * todavía no tiene, y deja el enlace de Woo en la base de datos.
 */
@Injectable()
export class WoocommerceDesdeMlService {
  private readonly logger = new Logger(WoocommerceDesdeMlService.name);

  constructor(
    private readonly wooApi: WoocommerceApiService,
    private readonly mercadoLibreService: MercadoLibreService,
    @InjectRepository(Products)
    private readonly productsRepo: Repository<Products>,
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
  ) {}

  async syncPublishedProductFromMercadoLibre() {
    return this.syncAllPublishedMlProductsInWoo();
  }

  /**
   * Sincroniza todos los productos publicados de MercadoLibre en WooCommerce
   */
  private async syncAllPublishedMlProductsInWoo() {
    try {
      const mlListResponse =
        await this.mercadoLibreService.getProductListFromML();
      const publishedItemIds = (mlListResponse.data?.results ?? []) as string[];
      const results: ResultadoCreacionWoo[] = [];

      for (const itemId of publishedItemIds) {
        const productDetailsResponse =
          await this.mercadoLibreService.getProductDetailsFromMl(itemId);
        const mlProduct = productDetailsResponse?.data;
        if (!mlProduct) continue;

        const candidate =
          this.extractWooCreationCandidateFromMlProduct(mlProduct);
        if (!candidate) continue;

        const dbProduct = await this.findDbProductBySku(candidate.sku);
        if (!dbProduct) continue;

        const existingWooProduct = await this.findWooProductBySku(
          candidate.sku,
        );
        if (existingWooProduct) {
          await this.updateWooLinkInDb(dbProduct, existingWooProduct);
          results.push({
            created: false,
            reason: 'already_exists',
            sku: candidate.sku,
            db_id: dbProduct.id,
            woo_id: existingWooProduct.id,
            woo_permalink: existingWooProduct.permalink ?? null,
            ml_id: mlProduct.id,
            ml_title: candidate.title,
          });
          continue;
        }

        const createdWooProduct = await this.createWooProductFromMl(
          candidate,
          dbProduct,
        );
        if (!createdWooProduct) continue;

        await this.updateWooLinkInDb(dbProduct, createdWooProduct);
        results.push({
          created: true,
          sku: candidate.sku,
          db_id: dbProduct.id,
          woo_id: createdWooProduct.id,
          woo_permalink: createdWooProduct.permalink ?? null,
          ml_id: mlProduct.id,
          ml_title: candidate.title,
        });
      }

      return results;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `No se pudo sincronizar todos los productos publicados de MercadoLibre en WooCommerce: ${message}`,
      );
      return null;
    }
  }

  private extractWooCreationCandidateFromMlProduct(
    mlProduct: PublicacionMl,
  ): CandidatoWooDesdeMl | null {
    if (
      Array.isArray(mlProduct.variations) &&
      mlProduct.variations.length > 0
    ) {
      for (const variation of mlProduct.variations) {
        const sku = variation?.attributes?.find(
          (attribute) => attribute.id === 'SELLER_SKU',
        )?.value_name;
        if (!sku) {
          continue;
        }

        const suffix = (variation.attribute_combinations ?? [])
          .map((attribute) => attribute.value_name)
          .filter(Boolean)
          .join(' ');

        return {
          sku,
          title: suffix ? `${mlProduct.title} ${suffix}` : mlProduct.title,
          stock:
            variation.available_quantity ?? mlProduct.available_quantity ?? 0,
          description: mlProduct.description ?? mlProduct.plain_text ?? null,
          ml_permalink: mlProduct.permalink ?? null,
          images: mlProduct.pictures ?? [],
        };
      }
    }

    const sku = mlProduct.attributes?.find(
      (attribute) => attribute.id === 'SELLER_SKU',
    )?.value_name;
    if (!sku) {
      return null;
    }

    return {
      sku,
      title: mlProduct.title,
      stock: mlProduct.available_quantity ?? 0,
      description: mlProduct.description ?? mlProduct.plain_text ?? null,
      ml_permalink: mlProduct.permalink ?? null,
      images: mlProduct.pictures ?? [],
    };
  }

  private async findDbProductBySku(sku: string) {
    return this.productsRepo
      .createQueryBuilder('p')
      .where('TRIM(p.cod_interno) = :sku OR TRIM(p.cod_barras) = :sku', { sku })
      .getOne();
  }

  private async findWooProductBySku(sku: string) {
    const response = await this.wooApi.get<ProductoWoo[]>('products', {
      sku,
      per_page: 1,
    });

    return response.data?.[0] ?? null;
  }

  private async createWooProductFromMl(
    candidate: CandidatoWooDesdeMl,
    dbProduct: Products,
  ) {
    const categories = await this.resolveWooCategoriesByTitle(candidate.title);
    const description = this.buildWooDescription(
      candidate.description,
      dbProduct,
    );
    const body = {
      name: candidate.title,
      type: 'simple',
      status: 'publish',
      description,
      short_description: dbProduct.descripcion,
      sku: candidate.sku,
      regular_price: String(dbProduct.venta_neto + dbProduct.venta_imp),
      manage_stock: true,
      stock_quantity: dbProduct.stock,
      stock_status: dbProduct.stock > 0 ? 'instock' : 'outofstock',
      ...(categories.length > 0 && { categories }),
      images: candidate.images.slice(0, 8).map((image) => ({
        src: image.secure_url ?? image.url,
      })),
    };

    try {
      const response = await this.wooApi.post<ProductoWoo>('products', body);

      this.logger.log(
        `Producto creado en WooCommerce | SKU=${candidate.sku} id=${response.data?.id}`,
      );

      await this.createActionNotification(
        'Producto creado en WooCommerce',
        `Se creó el producto ${candidate.title} (SKU ${candidate.sku}) en WooCommerce.`,
        response.data?.permalink ?? `/articulos/ver/${dbProduct.id}`,
      );

      return response.data ?? null;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `No se pudo crear producto en WooCommerce | SKU=${candidate.sku} error=${message}`,
      );
      return null;
    }
  }

  private buildWooDescription(
    mlDescription: string | null,
    dbProduct: Products,
  ) {
    const cleanMlDescription = (mlDescription ?? '').trim();
    if (cleanMlDescription.length > 0) {
      return cleanMlDescription;
    }

    return dbProduct.descripcion;
  }

  private async resolveWooCategoriesByTitle(title?: string) {
    const normalizedTitle = normalizeTitle(title);
    const categoryNames: string[] = [];

    if (normalizedTitle.includes('delantal')) {
      categoryNames.push('Delantales');
    }
    if (normalizedTitle.includes('jardinera')) {
      categoryNames.push('Jardineras');
    }

    if (categoryNames.length === 0) {
      return [];
    }

    const categories = await Promise.all(
      categoryNames.map((categoryName) =>
        this.findWooCategoryByName(categoryName),
      ),
    );

    return categories
      .filter((category): category is CategoriaWoo => category !== null)
      .map((category) => ({ id: category.id }));
  }

  private async findWooCategoryByName(
    name: string,
  ): Promise<CategoriaWoo | null> {
    try {
      const response = await this.wooApi.get<CategoriaWoo[]>(
        'products/categories',
        {
          search: name,
          per_page: 100,
        },
      );

      const categories = response.data ?? [];
      const normalizedName = normalizeTitle(name);
      const existingCategory =
        categories.find(
          (category) => normalizeTitle(category.name) === normalizedName,
        ) ?? null;

      if (existingCategory) {
        return existingCategory;
      }

      const createResponse = await this.wooApi.post<CategoriaWoo>(
        'products/categories',
        {
          name,
        },
      );

      this.logger.log(
        `Categoría creada en WooCommerce | name=${name} id=${createResponse.data?.id}`,
      );

      return createResponse.data ?? null;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `No se pudo resolver categoría WooCommerce "${name}": ${message}`,
      );
      return null;
    }
  }

  private async updateWooLinkInDb(
    dbProduct: Products,
    wooProduct: Pick<ProductoWoo, 'id' | 'permalink'>,
  ) {
    const nextId = wooProduct?.id ? String(wooProduct.id) : null;
    const nextLink = wooProduct?.permalink ?? null;

    if (
      dbProduct.publicado_ps === true &&
      dbProduct.id_ps === nextId &&
      dbProduct.enlace_ps === nextLink
    ) {
      return;
    }

    dbProduct.publicado_ps = true;
    dbProduct.id_ps = nextId;
    dbProduct.enlace_ps = nextLink;
    // update() solo escribe estas columnas: no pisa el stock
    await this.productsRepo.update(dbProduct.id, {
      publicado_ps: true,
      id_ps: nextId,
      enlace_ps: nextLink,
    });
  }

  private async createActionNotification(
    title: string,
    description: string,
    url?: string,
  ) {
    await this.notificationRepo.save({
      title,
      description,
      url,
      readed: false,
    });
  }
}
