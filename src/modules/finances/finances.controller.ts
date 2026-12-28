import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { RequestConUsuario } from 'src/common/types/usuario-jwt';
import { USUARIO_SISTEMA } from 'src/common/utils/db-errors.util';
import { ReceivablesService } from './receivables.service';
import { PayReceivableDto } from './dto/receivable.dto';
import { MlReleasesService } from './ml-releases.service';
import { CreateMlReleaseDto } from './dto/ml-release.dto';
import { FinancesService } from './finances.service';
import { CreateAccountDto, UpdateAccountDto } from './dto/account.dto';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { SetPaymentMethodAccountDto } from './dto/payment-method.dto';
import { GetMovementsDto, SaveMovementDto } from './dto/movement.dto';

@Controller('finances')
@ApiTags('Finances')
@ApiBearerAuth('jwt')
@UseGuards(JwtAuthGuard)
export class FinancesController {
  constructor(
    private readonly financesService: FinancesService,
    private readonly mlReleasesService: MlReleasesService,
    private readonly receivablesService: ReceivablesService,
  ) {}

  // ───────── Accounts ─────────

  // accounts with their current balance
  @Get('accounts')
  @ApiQuery({
    name: 'active',
    required: false,
    description: "'true' para solo activas",
  })
  async getAccounts(@Query('active') active?: string) {
    return await this.financesService.getAccounts(active === 'true');
  }

  @Post('accounts')
  async createAccount(@Body() dto: CreateAccountDto) {
    return await this.financesService.createAccount(dto);
  }

  @Put('accounts/:id')
  async updateAccount(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAccountDto,
  ) {
    return await this.financesService.updateAccount(id, dto);
  }

  // ───────── Categories ─────────

  @Get('categories')
  @ApiQuery({
    name: 'active',
    required: false,
    description: "'true' para solo activas",
  })
  async getCategories(@Query('active') active?: string) {
    return await this.financesService.getCategories(active === 'true');
  }

  @Post('categories')
  async createCategory(@Body() dto: CreateCategoryDto) {
    return await this.financesService.createCategory(dto);
  }

  @Put('categories/:id')
  async updateCategory(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    return await this.financesService.updateCategory(id, dto);
  }

  // ───────── Payment methods ─────────

  // payment methods with the account that receives their sales
  @Get('payment-methods')
  async getPaymentMethods() {
    return await this.financesService.getPaymentMethods();
  }

  @Put('payment-methods/:id')
  async setPaymentMethodAccount(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetPaymentMethodAccountDto,
  ) {
    return await this.financesService.setPaymentMethodAccount(id, dto);
  }

  // ───────── Receivables ─────────

  // direct sales saved as pending payment that have not been paid yet
  @Get('receivables')
  async getReceivables() {
    return await this.receivablesService.getPending();
  }

  @Post('receivables/:saleId/payment')
  async payReceivable(
    @Param('saleId', ParseIntPipe) saleId: number,
    @Body() dto: PayReceivableDto,
    @Req() req: RequestConUsuario,
  ) {
    return await this.receivablesService.pay(
      saleId,
      dto,
      req.user?.id ?? USUARIO_SISTEMA,
    );
  }

  // ───────── Mercado Libre releases ─────────

  // paid Mercado Libre sales whose money has not been released yet
  @Get('ml-releases/pending')
  @ApiQuery({
    name: 'includeOlder',
    required: false,
    description: "'true' para incluir ventas anteriores al inicio de la cuenta",
  })
  async getPendingMlReleases(@Query('includeOlder') includeOlder?: string) {
    return await this.mlReleasesService.getPending(includeOlder === 'true');
  }

  @Post('ml-releases')
  async createMlRelease(
    @Body() dto: CreateMlReleaseDto,
    @Req() req: RequestConUsuario,
  ) {
    return await this.mlReleasesService.create(
      dto,
      req.user?.id ?? USUARIO_SISTEMA,
    );
  }

  // ───────── Monthly summary ─────────

  @Get('summary/:month/:year')
  async getMonthlySummary(
    @Param('month', ParseIntPipe) month: number,
    @Param('year', ParseIntPipe) year: number,
  ) {
    return await this.financesService.getMonthlySummary(month, year);
  }

  // ───────── Movements ─────────

  @Get('movements')
  async getMovements(@Query() filters: GetMovementsDto) {
    return await this.financesService.getMovements(filters);
  }

  @Get('movements/:id')
  async getMovement(@Param('id', ParseIntPipe) id: number) {
    return await this.financesService.getMovement(id);
  }

  @Post('movements')
  async createMovement(
    @Body() dto: SaveMovementDto,
    @Req() req: RequestConUsuario,
  ) {
    return await this.financesService.createMovement(
      dto,
      req.user?.id ?? USUARIO_SISTEMA,
    );
  }

  @Put('movements/:id')
  async updateMovement(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveMovementDto,
    @Req() req: RequestConUsuario,
  ) {
    return await this.financesService.updateMovement(
      id,
      dto,
      req.user?.id ?? USUARIO_SISTEMA,
    );
  }

  @Delete('movements/:id')
  async deleteMovement(@Param('id', ParseIntPipe) id: number) {
    return await this.financesService.deleteMovement(id);
  }
}
