import { Info } from 'lucide-react';
import { imageLayout, parsePages } from '../lib/pdf-core';
import './image-conversion.css';

export function ImageThumbnail({ item, options, position }) {
  const layout = imageLayout(item.width, item.height, options);
  const scale = 92 / Math.max(layout.pageWidth, layout.pageHeight);
  return <div className="image-pdf-thumb">
    <div style={{ width: layout.pageWidth * scale, height: layout.pageHeight * scale }}>
      <img src={item.thumbnail} alt={`Trang ${position}`} draggable={false}
        style={{ width: layout.width * scale, height: layout.height * scale }} />
    </div>
  </div>;
}

export function PaperSettings({ options, option, count }) {
  return <>
    <label className="field-label">Khổ giấy
      <select value={options.paper} onChange={e => option('paper', e.target.value)}>
        <option value="auto">A4 tự động theo từng ảnh</option>
        <option value="portrait">A4 dọc</option>
        <option value="landscape">A4 ngang</option>
        <option value="image">Theo kích thước ảnh</option>
      </select>
    </label>
    <label className="field-label">Lề mỗi cạnh
      <select value={options.margin} onChange={e => option('margin', Number(e.target.value))}>
        <option value="0">Không lề</option>
        <option value="5">5 mm</option>
        <option value="10">10 mm</option>
        <option value="20">20 mm</option>
      </select>
    </label>
    <div className="summary-box"><span>Ảnh đã chọn<strong>{count}</strong></span><span>Số trang PDF<strong>{count}</strong></span></div>
    <div className="tip"><Info size={17} /><span>Ảnh được căn giữa và giữ nguyên tỷ lệ. Phần giấy thừa sẽ để trắng.</span></div>
  </>;
}

export function ExportSettings({ options, option, count }) {
  let selected = 0, error = '';
  if (count) {
    try { selected = parsePages(options.pages, count).length; }
    catch (e) { error = e.message; }
  }
  return <>
    <div className="segmented" role="group" aria-label="Định dạng ảnh">
      {['jpg', 'png'].map(format => <button key={format} className={options.format === format ? 'selected' : ''}
        aria-pressed={options.format === format} onClick={() => option('format', format)}>{format.toUpperCase()}</button>)}
    </div>
    <label className="field-label">Độ phân giải
      <select value={options.dpi} onChange={e => option('dpi', Number(e.target.value))}>
        <option value="72">72 DPI · Nhẹ</option>
        <option value="150">150 DPI · Tiêu chuẩn</option>
        <option value="300">300 DPI · Chi tiết cao</option>
      </select>
    </label>
    <label className="field-label">Trang cần xuất
      <input value={options.pages} onChange={e => option('pages', e.target.value)} placeholder="Tất cả trang" aria-invalid={!!error} />
      <small>Ví dụ 1, 3-5. Để trống để xuất tất cả.</small>
    </label>
    {error ? <p className="image-range-error">{error}</p> :
      <div className="tip"><Info size={17} /><span>{selected
        ? selected === 1 ? `Tải trực tiếp 1 ảnh ${options.format.toUpperCase()}.` : `Tải ${selected} ảnh ${options.format.toUpperCase()} trong một file ZIP.`
        : 'Một trang sẽ tải thành ảnh. Nhiều trang sẽ được gom vào file ZIP.'}</span></div>}
  </>;
}
