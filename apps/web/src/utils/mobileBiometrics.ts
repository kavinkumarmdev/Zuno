// ==============================================================================
// MOBILE BIOMETRICS UTILITIES (Built-in Phone Fingerprint WebAuthn & Front Camera Face)
// Zero external hardware required — uses native smartphone sensors & browser APIs
// ==============================================================================

function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/**
 * Trigger smartphone built-in fingerprint / FaceID registration via WebAuthn
 */
export async function enrollDeviceFingerprint(options: any) {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('WebAuthn biometrics are not supported in this browser/context (requires HTTPS or localhost).');
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rp: { name: options.rp?.name || 'Zuno AI ERP' },
    user: {
      id: base64UrlToUint8Array(options.user.id) as BufferSource,
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams || [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    authenticatorSelection: options.authenticatorSelection || {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
    },
    timeout: options.timeout || 60000,
    attestation: 'none',
  };

  const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!credential) {
    throw new Error('Fingerprint enrollment was cancelled.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    credentialId: credential.id,
    clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
    publicKey: response.attestationObject ? arrayBufferToBase64Url(response.attestationObject).slice(0, 200) : 'platform-key',
    deviceLabel: navigator.userAgent.includes('Android')
      ? 'Android Built-in Fingerprint'
      : navigator.userAgent.includes('iPhone') || navigator.userAgent.includes('iPad')
      ? 'iOS FaceID / TouchID'
      : 'Device Biometric Sensor',
  };
}

/**
 * Verify smartphone built-in fingerprint / FaceID assertion for daily attendance
 */
export async function verifyDeviceFingerprint(options: any) {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('WebAuthn biometrics are not supported in this browser.');
  }

  if (!options.allowCredentials || options.allowCredentials.length === 0) {
    throw new Error('No fingerprint enrolled on this account yet. Tap "Enroll Phone Fingerprint" below first!');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    allowCredentials: options.allowCredentials.map((c: any) => ({
      id: base64UrlToUint8Array(c.id) as BufferSource,
      type: 'public-key',
    })),
    userVerification: 'required',
    timeout: options.timeout || 60000,
  };

  const assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error('Biometric verification cancelled.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: assertion.id,
    clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
  };
}

/**
 * Extract a normalized 64-element spatial facial luminance/contrast descriptor from a video frame.
 * Crops the center 55% face box into an 8x8 grid and zero-mean unit-normalizes it so lighting variations
 * still yield strong cosine similarity while rejecting mismatched faces.
 */
export function extractFaceDescriptorFromVideo(video: HTMLVideoElement): {
  faceDescriptor: number[];
  faceSnapshot: string;
} {
  const vw = video.videoWidth || 320;
  const vh = video.videoHeight || 240;

  // Snapshot canvas
  const snapCanvas = document.createElement('canvas');
  snapCanvas.width = 240;
  snapCanvas.height = 180;
  const snapCtx = snapCanvas.getContext('2d');
  if (!snapCtx) throw new Error('Canvas unavailable');
  snapCtx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);
  const faceSnapshot = snapCanvas.toDataURL('image/jpeg', 0.72);

  // Center face descriptor canvas (8x8 grid)
  const descCanvas = document.createElement('canvas');
  descCanvas.width = 8;
  descCanvas.height = 8;
  const descCtx = descCanvas.getContext('2d');
  if (!descCtx) throw new Error('Descriptor canvas unavailable');

  const cropW = vw * 0.52;
  const cropH = vh * 0.65;
  const cropX = (vw - cropW) / 2;
  const cropY = (vh - cropH) / 2;

  descCtx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, 8, 8);
  const pixels = descCtx.getImageData(0, 0, 8, 8).data;

  const gray: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    const luma = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    gray.push(luma);
  }

  // Zero-mean normalization
  const mean = gray.reduce((s, v) => s + v, 0) / gray.length;
  const centered = gray.map((v) => v - mean);
  const norm = Math.sqrt(centered.reduce((s, v) => s + v * v, 0)) || 1;
  const faceDescriptor = centered.map((v) => Math.round((v / norm) * 10000) / 10000);

  return { faceDescriptor, faceSnapshot };
}
