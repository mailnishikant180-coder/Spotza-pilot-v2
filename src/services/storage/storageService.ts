import {
  createValidationError,
  failResult,
  okResult,
  resolveConfiguredClient,
  type ServiceResult,
} from '../supabase/serviceUtils';

export type SpotzaStorageBucket =
  | 'parking-images'
  | 'profile-images'
  | 'business-documents'
  | 'complaint-evidence';

export interface BucketPolicySpec {
  bucket: SpotzaStorageBucket;
  maxSizeBytes: number;
  allowedMimeTypes: readonly string[];
}

export const STORAGE_BUCKET_SPECS: Record<
  SpotzaStorageBucket,
  BucketPolicySpec
> = {
  'parking-images': {
    bucket: 'parking-images',
    maxSizeBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  },
  'profile-images': {
    bucket: 'profile-images',
    maxSizeBytes: 2 * 1024 * 1024, // 2 MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  },
  'business-documents': {
    bucket: 'business-documents',
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
  },
  'complaint-evidence': {
    bucket: 'complaint-evidence',
    maxSizeBytes: 10 * 1024 * 1024, // 10 MB
    allowedMimeTypes: [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ],
  },
};

export interface StorageUploadResult {
  bucket: SpotzaStorageBucket;
  storagePath: string;
}

function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'file';
  const cleaned = base
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.');
  return cleaned.length > 0 ? cleaned : `upload_${Date.now()}`;
}

export function validateStorageFile(
  bucket: SpotzaStorageBucket,
  file: Pick<File, 'name' | 'size' | 'type'>
): string | null {
  const spec = STORAGE_BUCKET_SPECS[bucket];
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > spec.maxSizeBytes) {
    const maxMb = (spec.maxSizeBytes / (1024 * 1024)).toFixed(0);
    return `File exceeds the ${maxMb} MB maximum size limit for ${bucket}.`;
  }
  if (!spec.allowedMimeTypes.includes(file.type)) {
    return `Unsupported file type (${file.type || 'unknown'}). Allowed types: ${spec.allowedMimeTypes.join(', ')}.`;
  }
  return null;
}

export function buildStorageObjectPath(params: {
  bucket: SpotzaStorageBucket;
  userId: string;
  resourceId?: string;
  fileName: string;
}): string {
  const safeUserId = params.userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = `${Date.now()}_${sanitizeFileName(params.fileName)}`;

  if (params.bucket === 'profile-images') {
    return `${safeUserId}/${safeFile}`;
  }

  const safeResourceId = (params.resourceId ?? 'general').replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  );
  return `${safeUserId}/${safeResourceId}/${safeFile}`;
}

/**
 * Uploads an image or private business document using the public anon client
 * subject to Supabase Storage RLS object policies (never uses privileged keys).
 */
export async function uploadToBucket(params: {
  bucket: SpotzaStorageBucket;
  userId: string;
  resourceId?: string;
  file: File;
}): Promise<ServiceResult<StorageUploadResult>> {
  if (!params.userId.trim()) {
    return createValidationError('Authenticated user ID is required to upload.');
  }

  if (
    (params.bucket === 'parking-images' ||
      params.bucket === 'business-documents' ||
      params.bucket === 'complaint-evidence') &&
    !params.resourceId?.trim()
  ) {
    return createValidationError(
      `Resource ID (listingId or businessProfileId) is required for ${params.bucket}.`
    );
  }

  const fileError = validateStorageFile(params.bucket, params.file);
  if (fileError) {
    return createValidationError(fileError);
  }

  const resolved = resolveConfiguredClient<StorageUploadResult>();
  if (!resolved.ready) return resolved.failure;

  const storagePath = buildStorageObjectPath({
    bucket: params.bucket,
    userId: params.userId,
    resourceId: params.resourceId,
    fileName: params.file.name,
  });

  const { error } = await resolved.client.storage
    .from(params.bucket)
    .upload(storagePath, params.file, {
      contentType: params.file.type,
      upsert: false,
    });

  if (error) {
    return failResult('STORAGE_ERROR', error.message, 'supabase');
  }

  return okResult({
    bucket: params.bucket,
    storagePath,
  });
}

export async function createSignedStorageUrl(
  bucket: SpotzaStorageBucket,
  storagePath: string,
  expiresInSeconds = 300
): Promise<ServiceResult<string>> {
  if (!storagePath.trim()) {
    return createValidationError('Storage path is required.');
  }

  const resolved = resolveConfiguredClient<string>();
  if (!resolved.ready) return resolved.failure;

  const { data, error } = await resolved.client.storage
    .from(bucket)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return failResult(
      'STORAGE_ERROR',
      error?.message ?? 'Unable to generate signed storage URL.',
      'supabase'
    );
  }

  return okResult(data.signedUrl);
}

export async function deleteStorageObject(
  bucket: SpotzaStorageBucket,
  storagePath: string
): Promise<ServiceResult<null>> {
  if (!storagePath.trim()) {
    return createValidationError('Storage path is required.');
  }

  const resolved = resolveConfiguredClient<null>();
  if (!resolved.ready) return resolved.failure;

  const { error } = await resolved.client.storage
    .from(bucket)
    .remove([storagePath]);

  if (error) {
    return failResult('STORAGE_ERROR', error.message, 'supabase');
  }

  return okResult(null);
}
