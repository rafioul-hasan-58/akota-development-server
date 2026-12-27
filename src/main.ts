import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { RequestMethod, ValidationPipe, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { EnvConfig } from './config/env.schema';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { CustomLogger } from './core/logger/logger.service';
import { API_DOCS_PATH, GLOBAL_PREFIX } from './core/constants';

async function bootstrap() {
  const logger = new CustomLogger();
  logger.log('Bootstrap starting...', 'Bootstrap');
  try {
    const app = await NestFactory.create(AppModule, {
      logger,
    });

    app.enableCors({
      origin: ['http://localhost:3000', 'https://akota.sourob.com'],
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    });

    app.setGlobalPrefix(GLOBAL_PREFIX, {
      exclude: [{ path: '/', method: RequestMethod.GET }],
    });

    // Enable URI versioning (e.g. /api/v1/auth/login)
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });

    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true, // strips properties not defined in the DTO
        forbidNonWhitelisted: true, // throws if extra unknown properties are sent
        transform: true, // auto-converts payloads into DTO class instances
      }),
    );

    const configService = app.get(ConfigService<EnvConfig, true>);
    const port = configService.get('PORT', { infer: true });

    const config = new DocumentBuilder()
      .setTitle('akota-development-server')
      .setDescription('API documentation for akota-development-server')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const documentFactory = () => SwaggerModule.createDocument(app, config);
    SwaggerModule.setup(API_DOCS_PATH, app, documentFactory, {
      customSiteTitle: 'akota-development-server API',
    });

    app.enableShutdownHooks();
    await app.listen(port);
    logger.log(`🚀 Server running on http://localhost:${port}`, 'Bootstrap');
  } catch (error) {
    logger.error(
      'Error during bootstrap:',
      error instanceof Error ? error.stack : String(error),
      'Bootstrap',
    );
    process.exitCode = 1;
  }
}
void bootstrap();
