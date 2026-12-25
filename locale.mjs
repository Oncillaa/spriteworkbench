const KEY = 'spriteworkbench.language';
let language = navigator.language.startsWith('ru') ? 'ru' : 'en';
try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'en' || saved === 'ru') language = saved;
} catch { /* private/storage-restricted mode */ }

const texts = [...document.querySelectorAll('[data-ru]')].map(node => [node, node.textContent, node.dataset.ru]);
const arias = [...document.querySelectorAll('[data-aria-ru]')].map(node => [node, node.getAttribute('aria-label'), node.dataset.ariaRu]);
const titles = [...document.querySelectorAll('[data-title-ru]')].map(node => [node, node.title, node.dataset.titleRu]);
export function t(en, ru) { return language === 'ru' ? ru : en; }

export function applyLanguage() {
  document.documentElement.lang = language;
  for (const [node, en, ru] of texts) node.textContent = t(en, ru);
  for (const [node, en, ru] of arias) node.setAttribute('aria-label', t(en, ru));
  for (const [node, en, ru] of titles) node.title = t(en, ru);
  const btn = document.getElementById('lang-button');
  btn.textContent = t('RU', 'EN');
  btn.lang = t('ru', 'en');
  btn.setAttribute('aria-label', t('Switch to Russian', 'Переключить на английский'));
}

export function toggleLanguage() {
  language = t('ru', 'en');
  try { localStorage.setItem(KEY, language); } catch { /* optional preference */ }
  applyLanguage();
}

const errors = {
  'PNG must be 8 MiB or smaller.':'PNG должен быть не больше 8 МиБ.',
  'This is not a PNG file.':'Это не файл PNG.',
  'This PNG has too many chunks.':'В PNG слишком много блоков.',
  'PNG contains a truncated chunk.':'Один из блоков PNG не записан до конца.',
  'PNG chunk type is invalid.':'Неверный тип блока PNG.',
  'PNG is missing its header.':'У PNG отсутствует заголовок.',
  'Animated PNG is not supported. Use a static sheet.':'APNG не поддерживается. Открой обычный PNG-лист.',
  'PNG contains an unknown required chunk.':'Неизвестный обязательный блок PNG.',
  'PNG header is malformed.':'Повреждён заголовок PNG.',
  'Unsupported or invalid PNG header.':'Заголовок PNG повреждён или не поддерживается.',
  'PNG palette is malformed.':'Повреждена палитра PNG.',
  'PNG image data is malformed.':'Некорректные данные изображения PNG.',
  'PNG contains damaged data.':'Данные PNG повреждены.',
  'PNG end marker is invalid.':'Некорректный конец PNG-файла.',
  'PNG is incomplete.':'PNG-файл записан не до конца.',
  'Image needs ≤ 4,194,304 pixels.':'Максимум 4 194 304 пикселя на изображение.',
  'No complete frames fit. Check size and offsets.':'Нет целых кадров. Проверь размер и отступы.',
  'Grid is too dense. Increase the frame size or spacing (4,096 frames max).':'Сетка слишком плотная (максимум 4 096 кадров). Увеличь размер кадра или промежуток.',
  'Sequence can hold up to 256 frames.':'В последовательности не больше 256 кадров.',
  'Contact sheet is too large. Deselect some frames.':'Лист слишком большой. Убери несколько кадров из последовательности.',
};
const numeric = {
  'Image width':'Ширина изображения','Image height':'Высота изображения','Frame width':'Ширина кадра',
  'Frame height':'Высота кадра','Left offset':'Отступ слева','Top offset':'Отступ сверху',
  'Horizontal gap':'Промежуток по горизонтали','Vertical gap':'Промежуток по вертикали','FPS':'FPS',
};
export function errorText(error) {
  const msg = error instanceof Error ? error.message : String(error);
  if (errors[msg]) return t(msg, errors[msg]);
  const match = /^(.*?) must be a whole number from (\d+) to (\d+)\.$/.exec(msg);
  if (match && numeric[match[1]]) return t(msg, `${numeric[match[1]]}: введи целое число от ${match[2]} до ${match[3]}.`);
  return t('The operation failed. Try another PNG or adjust the grid.', 'Не получилось. Попробуй другой PNG или измени сетку.');
}
