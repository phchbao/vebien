// Extracts the outlines of the chosen Phosphor icons (MIT) into src/assets/icons.json.
import { readFileSync, writeFileSync } from 'node:fs';

const ICONS = {
  'fork-knife': 'Dao nĩa', 'bowl-steam': 'Tô nóng', 'bowl-food': 'Tô cơm', 'cooking-pot': 'Nồi', bread: 'Bánh mì',
  hamburger: 'Burger', pizza: 'Pizza', fish: 'Cá', shrimp: 'Tôm', egg: 'Trứng', pepper: 'Ớt', carrot: 'Cà rốt',
  coffee: 'Cà phê', 'coffee-bean': 'Hạt cà phê', 'beer-stein': 'Bia', 'ice-cream': 'Kem', cake: 'Bánh kem', orange: 'Cam',
  leaf: 'Lá', flower: 'Hoa', 'flower-lotus': 'Hoa sen', scissors: 'Kéo', 'hair-dryer': 'Máy sấy', 't-shirt': 'Áo',
  dress: 'Váy', sneaker: 'Giày', 'shopping-bag': 'Túi', 'shopping-cart': 'Xe đẩy', storefront: 'Cửa hàng', house: 'Nhà',
  phone: 'Điện thoại', 'map-pin': 'Địa chỉ', clock: 'Giờ mở cửa', star: 'Sao', heart: 'Tim', crown: 'Vương miện',
  fire: 'Lửa', percent: 'Giảm giá', tag: 'Nhãn giá', motorcycle: 'Xe máy', car: 'Ô tô', truck: 'Xe tải',
  wrench: 'Sửa chữa', tooth: 'Răng', pill: 'Thuốc', 'paw-print': 'Thú cưng', book: 'Sách', camera: 'Máy ảnh',
  barbell: 'Tạ', 'arrow-fat-right': 'Mũi tên',
};

const icons = Object.entries(ICONS).map(([id, label]) => {
  const svg = readFileSync(`node_modules/@phosphor-icons/core/assets/fill/${id}-fill.svg`, 'utf8');
  const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
  const shapes = svg.match(/<(path|circle|rect|line|poly\w+|ellipse)\b/g) ?? [];
  if (paths.length === 0 || shapes.length !== paths.length) throw new Error(`${id}: not a pure path icon`);
  return { id, label, d: paths.join('') };
});
writeFileSync('src/assets/icons.json', `${JSON.stringify(icons, null, 1)}\n`);
console.log(`${icons.length} icons`);
