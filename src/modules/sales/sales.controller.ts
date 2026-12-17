import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { SalesService } from './sales.service';
import { GetSalesDto } from './dto/get.dto';
import { RequestConUsuario } from 'src/common/types/usuario-jwt';
import { CreateSaleDto } from './dto/create-sale.dto';
@Controller('sales')
@ApiTags('Sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}
  // get all sales
  @Get()
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  async getAllSales(@Query() t: GetSalesDto) {
    return await this.salesService.getAllSales(t);
  }

  //get extra costs types
  @Get('extra-costs')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  async getExtraCosts() {
    return await this.salesService.getExtraCosts();
  }

  // get last extra costs used for a specific product
  @Get('extra-costs/last/:productId')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  async getLastExtraCostsByProduct(@Param('productId') productId: number) {
    return await this.salesService.getLastExtraCostsByProduct(productId);
  }

  // get a sale by id
  @Get(':id')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  async getSaleById(@Param('id') id: number) {
    return await this.salesService.getSaleById(id);
  }
  @Post()
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiBody({ type: CreateSaleDto })
  async createSale(
    @Body() createSale: CreateSaleDto,
    @Req() req: RequestConUsuario,
  ) {
    return await this.salesService.createSale(createSale, req.user?.id);
  }
}
