// In-app QR scanner. Uses the native BarcodeDetector when the browser has it,
// otherwise the vendored jsQR library. Camera frames never leave the device.

let stream = null;
let running = false;
let jsQRLoading = null;

function loadJsQR() {
  if (globalThis.jsQR) return Promise.resolve(globalThis.jsQR);
  if (!jsQRLoading) {
    jsQRLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/jsqr/jsQR.js';
      s.onload = () => resolve(globalThis.jsQR);
      s.onerror = () => reject(new Error('Could not load the QR reader.'));
      document.head.appendChild(s);
    });
  }
  return jsQRLoading;
}

async function makeDetector() {
  if ('BarcodeDetector' in globalThis) {
    try {
      const formats = await globalThis.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const det = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
        return async (video) => {
          const codes = await det.detect(video);
          return codes.length ? codes[0].rawValue : null;
        };
      }
    } catch {
      /* fall through to jsQR */
    }
  }
  const jsQR = await loadJsQR();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;
    const scale = Math.min(1, 640 / Math.max(vw, vh));
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return code ? code.data : null;
  };
}

export function cameraSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export async function startScanner(video, onText, onError) {
  stopScanner();
  if (!cameraSupported()) {
    onError('This browser cannot use the camera here. Type the code printed under the QR code instead.');
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) {
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    onError(
      denied
        ? 'Camera permission was blocked. Allow camera access for this site in your browser settings, or type the code printed under the QR code.'
        : 'Could not start the camera. Type the code printed under the QR code instead.'
    );
    return;
  }
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    /* some browsers autoplay anyway */
  }
  let detect;
  try {
    detect = await makeDetector();
  } catch (e) {
    onError(e.message);
    stopScanner();
    return;
  }
  running = true;
  let last = 0;
  const tick = async (t) => {
    if (!running) return;
    if (t - last > 150 && video.readyState >= 2) {
      last = t;
      try {
        const text = await detect(video);
        if (text && running) {
          onText(text);
          return;
        }
      } catch {
        /* keep scanning */
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function stopScanner() {
  running = false;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}
