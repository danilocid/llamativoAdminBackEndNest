import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { version } from '../package.json';
import { mensajeDeError } from './common/utils/errores.util';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // El límite por defecto de Express (100kb) no alcanza para un mes completo
  // del RCV que envía el servicio de scraping (POST /purchases/import)
  app.useBodyParser('json', { limit: '5mb' });

  // Ejecutar migraciones automáticamente al iniciar
  try {
    const ds = app.get(DataSource);
    await ds.runMigrations();
    Logger.log('Migraciones ejecutadas correctamente', 'Bootstrap');
  } catch (error: unknown) {
    Logger.error(
      'Error al ejecutar migraciones: ' + mensajeDeError(error),
      'Bootstrap',
    );
  }

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.enableCors({
    origin: [
      'http://localhost:4200',
      'https://localhost:4200',
      'https://llamativo-admin.web.app',
      'http://192.168.2.41:4200',
    ],
    credentials: true,
  });
  const config = new DocumentBuilder()
    .setTitle('Llamativo API')
    .setVersion('1.0')
    .addBearerAuth(
      {
        bearerFormat: 'JWT',
        type: 'http',
      },
      'jwt',
    )
    .build();
  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api-docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'none',
    },
  });
  await app.listen(process.env.PORT || 3000);
  const url = await app.getUrl();
  Logger.log(`Version: ${version}`, 'Bootstrap');
  Logger.log(
    `Application is running on port: ${process.env.PORT || '3000 - default'}`,
    'Bootstrap',
  );
  Logger.log(`Swagger is running on: ${url}/api-docs`, 'Bootstrap');
}
bootstrap();
