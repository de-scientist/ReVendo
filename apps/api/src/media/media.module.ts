import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuthorizationModule } from '../authorization/authorization.module';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv, resolveMediaStorageProvider } from '../config/env';
import { DatabaseModule } from '../database/database.module';
import { AdminMediaController } from './admin-media.controller';
import { EntityMediaService } from './entity-media.service';
import { MediaController } from './media.controller';
import {
  CloudinaryMediaStorageProvider,
  LocalMediaStorageProvider,
  UnconfiguredMediaStorageProvider,
} from './media-storage.adapters';
import { MEDIA_STORAGE_PROVIDER } from './media-storage.types';
import { MediaService } from './media.service';
import { PublicMediaController } from './public-media.controller';

@Global()
@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [MediaController, AdminMediaController, PublicMediaController],
  providers: [
    {
      provide: MEDIA_STORAGE_PROVIDER,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) => {
        const mode = resolveMediaStorageProvider(env);
        if (mode === 'local') {
          const apiBaseUrl = `http://127.0.0.1:${env.API_PORT}/api/v1`;
          const publicBaseUrl = env.MEDIA_PUBLIC_BASE_URL ?? `${apiBaseUrl}/media/public`;
          return new LocalMediaStorageProvider(
            env.MEDIA_LOCAL_ROOT,
            publicBaseUrl,
            apiBaseUrl,
            env.NODE_ENV,
          );
        }
        if (
          mode === 'cloudinary' &&
          env.CLOUDINARY_CLOUD_NAME &&
          env.CLOUDINARY_API_KEY &&
          env.CLOUDINARY_API_SECRET
        ) {
          return new CloudinaryMediaStorageProvider({
            cloudName: env.CLOUDINARY_CLOUD_NAME,
            apiKey: env.CLOUDINARY_API_KEY,
            apiSecret: env.CLOUDINARY_API_SECRET,
            uploadFolder: env.CLOUDINARY_UPLOAD_FOLDER,
          });
        }
        return new UnconfiguredMediaStorageProvider();
      },
    },
    MediaService,
    EntityMediaService,
  ],
  exports: [MEDIA_STORAGE_PROVIDER, MediaService, EntityMediaService],
})
export class MediaModule {}
