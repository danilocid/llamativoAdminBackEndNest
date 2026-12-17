import {
  Controller,
  Get,
  Param,
  Post,
  Body,
  Query,
  ParseIntPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import { ApiTags, ApiQuery, ApiBody } from '@nestjs/swagger';
import { GetCodeDto } from './dto/get-code.dto';
import { AsociarVentaMlDto } from './dto/asociar-venta-ml.dto';
import { VincularVentaExistenteDto } from './dto/vincular-venta-existente.dto';
import { MercadoLibreService } from './mercado-libre.service';
import { SincronizacionVentasMlService } from './sincronizacion-ventas-ml.service';
import { VentasMlService } from './ventas-ml.service';
import { MercadoLibreAuthService } from './mercado-libre-auth.service';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequestConUsuario } from 'src/common/types/usuario-jwt';

@Controller('mercado-libre')
@ApiTags('Mercado Libre')
export class MercadoLibreController {
  constructor(
    private readonly mercadoLibreService: MercadoLibreService,
    private readonly mercadoLibreAuthService: MercadoLibreAuthService,
    private readonly sincronizacionVentasMlService: SincronizacionVentasMlService,
    private readonly ventasMlService: VentasMlService,
  ) {}

  // Callback OAuth de Mercado Libre: los servidores de ML redirigen el navegador
  // a esta URL sin JWT, por lo que NO puede llevar JwtAuthGuard (se rompería el
  // flujo de autorización). Idealmente debería validar el parámetro `state`.
  @Get()
  async getAuthCode(@Query() query: GetCodeDto) {
    return this.mercadoLibreAuthService.getAuthCode(query);
  }

  @UseGuards(JwtAuthGuard)
  @Get('list-products')
  async listProducts() {
    const resultado = await this.mercadoLibreService.listProducts();
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Publicaciones de Mercado Libre revisadas.',
      ...resultado,
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get('list-sales')
  async listSales() {
    const resultado = await this.sincronizacionVentasMlService.listSales();
    return {
      serverResponseCode: 200,
      serverResponseMessage:
        resultado.error ?? 'Ventas de Mercado Libre obtenidas.',
      ...resultado,
    };
  }

  @UseGuards(JwtAuthGuard)
  @Get('sync-sales')
  async syncSales() {
    return this.sincronizacionVentasMlService.syncSales();
  }

  @UseGuards(JwtAuthGuard)
  @Get('ventas-ml/:id')
  async getVentaMlById(@Param('id', ParseIntPipe) id: number) {
    return this.ventasMlService.getVentaMlById(id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('ventas-ml/asociar')
  @ApiBody({ type: AsociarVentaMlDto })
  async asociarVentaMl(
    @Body() dto: AsociarVentaMlDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.ventasMlService.asociarVentaMl(dto, req.user?.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('ventas-ml/vincular')
  @ApiBody({ type: VincularVentaExistenteDto })
  async vincularVentaExistente(@Body() dto: VincularVentaExistenteDto) {
    return this.ventasMlService.vincularVentaExistente(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('ventas-ml')
  @ApiQuery({
    name: 'paquete',
    required: false,
    type: String,
    description: 'Buscar por numero de paquete (id de envio de Mercado Libre)',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Número de página (default: 1)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Cantidad por página (default: 10)',
  })
  @ApiQuery({
    name: 'estado',
    required: false,
    type: String,
    description: 'Filtrar por estado (paid, delivered, cancelled, etc.)',
  })
  @ApiQuery({
    name: 'asociada',
    required: false,
    type: String,
    description:
      'Filtrar por asociación: true = asociadas, false = sin asociar',
  })
  async getVentasMl(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('estado') estado?: string,
    @Query('asociada') asociada?: string,
    @Query('paquete') paquete?: string,
  ) {
    return this.ventasMlService.getVentasMl(
      page || 1,
      limit || 10,
      estado,
      asociada,
      paquete,
    );
  }
}
