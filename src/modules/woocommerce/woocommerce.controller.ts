import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { WoocommerceService } from './woocommerce.service';
import { ListWoocommerceProductsDto } from './dto/list-woocommerce-products.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

// Todos los endpoints escriben en la tienda real: requieren JWT
@ApiTags('woocommerce')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('woocommerce')
export class WoocommerceController {
  constructor(private readonly woocommerceService: WoocommerceService) {}

  @Get('products')
  async listProducts(@Query() t: ListWoocommerceProductsDto) {
    // `sincronizar` viene activado por defecto: con `false` solo se compara
    const resultado = await this.woocommerceService.listProducts(t, {
      soloLectura: t.sincronizar === false,
    });

    await this.woocommerceService.notificarCambiosDeSincronizacion(
      resultado.cambios,
    );

    return resultado;
  }

  @Post('products/sync-from-mercado-libre')
  syncPublishedProductFromMercadoLibre() {
    return this.woocommerceService.syncPublishedProductFromMercadoLibre();
  }
}
