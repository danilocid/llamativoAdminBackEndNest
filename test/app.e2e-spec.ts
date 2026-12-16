import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { PassportModule } from '@nestjs/passport';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { HttpExceptionFilter } from 'src/common/exceptions/http-exception.filter';
import { JwtStrategy } from 'src/modules/auth/jwt-strategy/jwt.strategy';
import { SalesController } from 'src/modules/sales/sales.controller';
import { SalesService } from 'src/modules/sales/sales.service';

/**
 * Pruebas de la capa HTTP sin base de datos: guard JWT real, ValidationPipe
 * con la misma configuración que main.ts y el filtro de excepciones global.
 * El servicio de ventas se reemplaza por un mock.
 */
describe('API (e2e)', () => {
  const SECRETO = 'secreto-de-prueba-e2e';
  let app: INestApplication;
  let token: string;
  const salesService = {
    getAllSales: jest.fn(),
    getSaleById: jest.fn(),
    createSale: jest.fn(),
    getExtraCosts: jest.fn(),
  };

  const ventaValida = {
    cliente: '11111111-1',
    tipo_documento: 1,
    documento: 123,
    medio_pago: 1,
    monto_neto: 1000,
    monto_imp: 190,
    costo_neto: 500,
    costo_imp: 95,
    productos: [
      {
        articulo: 1,
        cantidad: 1,
        precio_neto: 1000,
        precio_imp: 190,
        costo_neto: 500,
        costo_imp: 95,
      },
    ],
    extraCosts: [] as unknown[],
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = SECRETO;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [PassportModule.register({ defaultStrategy: 'jwt' })],
      controllers: [SalesController],
      providers: [
        JwtStrategy,
        { provide: SalesService, useValue: salesService },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();

    token = new JwtService({ secret: SECRETO }).sign({
      id: 4,
      name: 'Prueba',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  it('sin token responde 401 con el formato estándar', async () => {
    const res = await request(app.getHttpServer()).get('/sales').expect(401);

    expect(res.body).toEqual({
      serverResponseCode: 401,
      serverResponseMessage: 'Unauthorized',
      data: null,
    });
    expect(salesService.getAllSales).not.toHaveBeenCalled();
  });

  it('con un token firmado con otro secreto responde 401', async () => {
    const ajeno = new JwtService({ secret: 'otro' }).sign({ id: 1 });

    await request(app.getHttpServer())
      .get('/sales')
      .set('Authorization', `Bearer ${ajeno}`)
      .expect(401);
  });

  it('crea la venta con el usuario del token', async () => {
    salesService.createSale.mockResolvedValue({ id: 10 });

    await request(app.getHttpServer())
      .post('/sales')
      .set('Authorization', `Bearer ${token}`)
      .send(ventaValida)
      .expect(201);

    expect(salesService.createSale).toHaveBeenCalledWith(
      expect.objectContaining({ documento: 123 }),
      4,
    );
  });

  it('rechaza campos que no están en el DTO (400 con el formato estándar)', async () => {
    const res = await request(app.getHttpServer())
      .post('/sales')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...ventaValida, usuario: 99 })
      .expect(400);

    expect(res.body.serverResponseCode).toBe(400);
    expect(res.body.serverResponseMessage).toContain('usuario');
    expect(salesService.createSale).not.toHaveBeenCalled();
  });

  it('una venta duplicada responde 409', async () => {
    salesService.createSale.mockRejectedValue(
      new ConflictException('Venta ya existe.'),
    );

    const res = await request(app.getHttpServer())
      .post('/sales')
      .set('Authorization', `Bearer ${token}`)
      .send(ventaValida)
      .expect(409);

    expect(res.body).toEqual({
      serverResponseCode: 409,
      serverResponseMessage: 'Venta ya existe.',
      data: null,
    });
  });

  it('un error inesperado responde 500 sin exponer el detalle', async () => {
    salesService.getAllSales.mockRejectedValue(
      new Error('ER_ACCESS_DENIED: detalle interno'),
    );

    const res = await request(app.getHttpServer())
      .get('/sales')
      .query({ page: 1 })
      .set('Authorization', `Bearer ${token}`)
      .expect(500);

    expect(res.body.serverResponseMessage).toBe('Error interno del servidor');
  });
});
