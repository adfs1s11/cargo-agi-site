import {parseRegistrationText} from '../assets/js/core/vehicle-registration.js';

export async function registrationImage(file, forCloud = false) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file?.type) || file.size > 20 * 1024 * 1024)
    throw Error('20MB 이하의 JPG·PNG·WebP 사진을 선택하세요.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40000000) throw Error('등록증 부분만 잘라 다시 선택하세요.');
    const scale = Math.min(1, (forCloud ? 2800 : 2200) / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [.92, .80, .65]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && (!forCloud || blob.size <= 1000000)) return blob;
    }
    throw Error('사진 용량이 큽니다. 등록증 부분만 잘라 다시 선택하세요.');
  } finally { bitmap.close(); }
}

export async function paddleRegistration(file, progress, signal) {
  const image = await registrationImage(file);
  const items = await readPaddleItems(image, progress, signal);
  return parseRegistrationText(items.map(item => item.text).join('\n'));
}

export async function readPaddleItems(image, progress, signal) {
  progress('한국어 인식 모델 준비 중 · 첫 사용 시 시간이 걸릴 수 있습니다.');
  const {PaddleOCR} = await import('./vendor/paddle.mjs');
  const base = new URL('./vendor/', import.meta.url).href;
  const detector = 'PP-OCRv5_mobile_det', recognizer = 'korean_PP-OCRv5_mobile_rec';
  let worker, timer, rejectStop;
  const stopped = new Promise((_, reject) => { rejectStop = reject; });
  const stop = () => { worker?.terminate(); rejectStop(Error('인식이 중단됐습니다. 사진을 확인하고 다시 시도하세요.')); };
  if (signal?.aborted) throw Error('인식이 취소되었습니다.');
  signal?.addEventListener('abort', stop, {once:true});
  try {
    timer = setTimeout(stop, 150000);
    const model = await Promise.race([PaddleOCR.create({
      worker:{createWorker:() => (worker = new Worker(base+'assets/worker-entry-C9UNuyOJ.js', {type:'module'}))},
      textDetectionModelName:detector, textDetectionModelAsset:{url:base + detector + '.tar'},
      textRecognitionModelName:recognizer, textRecognitionModelAsset:{url:base + recognizer + '.tar'},
      ortOptions:{backend:'wasm', numThreads:1, wasmPaths:base}
    }), stopped]);
    progress('등록증 글자와 차량 제원 인식 중…');
    const [result] = await Promise.race([model.predict(image), stopped]);
    return result.items;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    worker?.terminate();
  }
}

