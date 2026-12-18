const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.78;
export const MAX_SITE_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB hard limit after compression

export interface PreparedSiteImage {
  uri: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export async function pickAndCompressSiteImage(
  source: 'camera' | 'gallery',
): Promise<PreparedSiteImage | null> {
  let ImagePicker: typeof import('expo-image-picker');
  let ImageManipulator: typeof import('expo-image-manipulator');
  try {
    ImagePicker = await import('expo-image-picker');
    ImageManipulator = await import('expo-image-manipulator');
  } catch {
    throw new Error(
      'Camera and gallery picker require rebuilding the Android/iOS development build with expo-image-picker and expo-image-manipulator.',
    );
  }

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to take a site photo.');
    }
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to choose a site photo.');
    }
  }

  const pickerOptions = {
    mediaTypes: ['images'] as ('images')[],
    allowsEditing: true,
    aspect: [16, 9] as [number, number],
    quality: 0.9,
    exif: false,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(pickerOptions)
      : await ImagePicker.launchImageLibraryAsync(pickerOptions);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  if (
    asset.mimeType &&
    !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(asset.mimeType.toLowerCase())
  ) {
    throw new Error('Unsupported image format. Please choose a JPEG, PNG, or WebP image.');
  }

  const origW = asset.width || MAX_DIMENSION;
  const origH = asset.height || MAX_DIMENSION;
  const actions: import('expo-image-manipulator').Action[] = [];

  if (origW > MAX_DIMENSION || origH > MAX_DIMENSION) {
    if (origW >= origH) {
      actions.push({ resize: { width: MAX_DIMENSION } });
    } else {
      actions.push({ resize: { height: MAX_DIMENSION } });
    }
  }

  // Re-encoding to JPEG strips EXIF/GPS metadata and normalizes orientation
  const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
    compress: JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
  });

  const resp = await fetch(manipulated.uri);
  const buffer = await resp.arrayBuffer();
  const sizeBytes = buffer.byteLength;

  if (sizeBytes === 0) {
    throw new Error('Selected image file is empty.');
  }
  if (sizeBytes > MAX_SITE_IMAGE_UPLOAD_BYTES) {
    throw new Error('Image is still too large after compression (max 2 MB). Please choose another photo.');
  }

  return {
    uri: manipulated.uri,
    width: manipulated.width,
    height: manipulated.height,
    sizeBytes,
  };
}
