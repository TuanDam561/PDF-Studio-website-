import { Zip, ZipPassThrough } from 'fflate';
import { MAX_TOTAL_SIZE, parsePages, stripExtension } from './pdf-core';
import { openPdf } from './pdf-view';
import { WorkerTask } from './worker-task';

const MAX_PIXELS = 16_000_000;
const MAX_EDGE = 16384;
const safeName = name => stripExtension(name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 140) || 'tai-lieu';

function encode(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === type) resolve(blob);
    else reject(new Error('Không tạo được ảnh. Hãy thử kích thước nhỏ hơn.'));
  }, type, quality));
}

export async function readImage(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error(`“${file.name}” vượt giới hạn 20 MB/ảnh.`);
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = bytes[0] === 137 && header.slice(1, 4) === 'PNG';
  const webp = header.startsWith('RIFF') && header.slice(8) === 'WEBP';
  if (!jpeg && !png && !webp) throw new Error(`“${file.name}” không phải ảnh JPG, PNG hoặc WebP.`);
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`Không đọc được ảnh “${file.name}”. Hãy kiểm tra file.`);
  try {
    const { width, height } = bitmap;
    if (width * height > MAX_PIXELS || Math.max(width, height) > MAX_EDGE) {
      throw new Error(`“${file.name}” quá lớn. Mỗi ảnh tối đa 16 triệu điểm ảnh và 16.384 px mỗi chiều.`);
    }
    const thumb = document.createElement('canvas');
    const scale = Math.min(1, 280 / Math.max(width, height));
    thumb.width = Math.max(1, Math.round(width * scale));
    thumb.height = Math.max(1, Math.round(height * scale));
    thumb.getContext('2d').drawImage(bitmap, 0, 0, thumb.width, thumb.height);
    return { id: crypto.randomUUID(), file, width, height, jpeg, thumbnail: thumb.toDataURL() };
  } finally { bitmap.close(); }
}

export async function imagesToPdf(items, options, signal, progress) {
  // Decode one source at a time. Drawing also applies phone camera EXIF orientation.
  const inputs = [];
  let size = 0;
  for (const item of items) {
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(item.file);
    const canvas = document.createElement('canvas');
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const blob = await encode(canvas, item.jpeg ? 'image/jpeg' : 'image/png', .95);
      size += blob.size;
      if (size > MAX_TOTAL_SIZE) throw new Error('Ảnh sau khi xử lý vượt 200 MB. Hãy chia thành nhiều lần.');
      inputs.push(blob);
      progress(Math.round(inputs.length / items.length * 40));
    } finally { bitmap.close(); canvas.width = canvas.height = 0; }
  }
  signal.throwIfAborted();
  const { bytes } = await WorkerTask({ action: 'images-to-pdf', inputs, options }, signal,
    value => progress(40 + Math.round(value * .6)));
  return new File([bytes], safeName(items[0].file.name) + '.pdf', { type: 'application/pdf' });
}

async function renderImage(page, options, signal) {
  const viewport = page.getViewport({ scale: options.dpi / 72 });
  const w = Math.ceil(viewport.width), h = Math.ceil(viewport.height);
  if (w * h > MAX_PIXELS || Math.max(w, h) > MAX_EDGE) {
    throw new Error(`Trang ${page.pageNumber} quá lớn ở độ phân giải này. Hãy giảm mức DPI hoặc chọn trang khác.`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  let rendering;
  const stop = () => rendering?.cancel();
  try {
    signal.throwIfAborted();
    rendering = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'white' });
    signal.addEventListener('abort', stop, { once: true });
    await rendering.promise;
    signal.throwIfAborted();
    return await encode(canvas, options.format === 'png' ? 'image/png' : 'image/jpeg', .93);
  } finally {
    signal.removeEventListener('abort', stop);
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

export async function pdfToImages(item, options, signal, progress) {
  const indices = parsePages(options.pages, item.count);
  const stem = safeName(item.file.name);
  const input = await item.file.arrayBuffer();
  signal.throwIfAborted();
  const task = openPdf(input);
  const stop = () => task.destroy().catch(() => {});
  signal.addEventListener('abort', stop, { once: true });
  try {
    const doc = await task.promise;
    const parts = [];
    const zip = indices.length > 1 ? new Zip((error, chunk) => {
      if (error) throw error;
      parts.push(chunk);
    }) : null;
    let size = 0;
    for (const [i, index] of indices.entries()) {
      signal.throwIfAborted();
      const page = await doc.getPage(index + 1);
      const blob = await renderImage(page, options, signal);
      signal.throwIfAborted();
      const label = String(index + 1).padStart(Math.max(3, String(item.count).length), '0');
      const name = `${stem}-trang-${label}.${options.format}`;
      if (!zip) return new File([blob], name, { type: blob.type });
      size += blob.size;
      if (size > MAX_TOTAL_SIZE) throw new Error('Tổng ảnh xuất vượt 200 MB. Hãy giảm DPI, chọn JPG hoặc xuất ít trang hơn.');
      const entry = new ZipPassThrough(name);
      zip.add(entry);
      entry.push(new Uint8Array(await blob.arrayBuffer()), true);
      progress(Math.round((i + 1) / indices.length * 98));
    }
    zip.end();
    return new File(parts, stem + '-anh.zip', { type: 'application/zip' });
  } finally {
    signal.removeEventListener('abort', stop);
    await task.destroy().catch(() => {});
  }
}
