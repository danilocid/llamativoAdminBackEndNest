import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiParam,
  ApiQuery,
  ApiBody,
} from '@nestjs/swagger';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import { ReportDataTypeDto } from './dto/report-data-type.dto';
import { InsertReportDataDto } from './dto/insert-report-data.dto';

@Controller('reports')
@ApiTags('Reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  //get report data

  // get monthly sales
  @Get('monthly-sales/:month/:year')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiParam({
    name: 'month',
    description: 'Número de mes',
    example: 1,
  })
  @ApiParam({
    name: 'year',
    description: 'Año',
    example: 2021,
  })
  async getMonthlySales(@Param() t: { month: string; year: string }) {
    return await this.reportsService.getMonthlySales(
      Number(t.month),
      Number(t.year),
    );
  }

  // Resumen anual: el año pedido contra los dos anteriores
  @Get('annual/:year')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiParam({
    name: 'year',
    description: 'Año',
    example: 2026,
  })
  async getAnnualReport(@Param('year', ParseIntPipe) year: number) {
    return await this.reportsService.getAnnualReport(year);
  }

  // get report data types
  @Get('data-types')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiQuery({
    name: 'activo',
    description: 'Estado activo',
    example: 1,
  })
  async getReportDataTypes(@Query() t: { activo?: string }) {
    // El front envía activo=1 para pedir solo los activos
    return await this.reportsService.getReportDataTypes(
      t.activo === '1' || t.activo === 'true',
    );
  }

  //create report data type
  @Post('data-types')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiBody({ type: ReportDataTypeDto })
  async createReportDataType(@Body() body: ReportDataTypeDto) {
    return await this.reportsService.createReportDataType(body);
  }

  // update report data type
  @Patch('data-types/:id')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiBody({ type: ReportDataTypeDto })
  @ApiParam({
    name: 'id',
    description: 'Id del tipo de dato de reporte',
    example: 1,
  })
  async updateReportDataType(
    @Param() t: { id: string },
    @Body() body: ReportDataTypeDto,
  ) {
    return await this.reportsService.updateReportDataType(Number(t.id), body);
  }

  @Get('data/:month/:year')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiParam({
    name: 'month',
    description: 'Número de mes',
    example: 1,
  })
  @ApiParam({
    name: 'year',
    description: 'Año',
    example: 2021,
  })
  async getReportData(@Param() t: { month: string; year: string }) {
    return await this.reportsService.getReportData(
      Number(t.month),
      Number(t.year),
    );
  }

  @Post('data')
  @ApiBearerAuth('jwt')
  @UseGuards(JwtAuthGuard)
  @ApiBody({ type: InsertReportDataDto })
  async insertReportData(@Body() body: InsertReportDataDto) {
    return await this.reportsService.insertReportData(body);
  }
}
