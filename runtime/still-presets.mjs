// These are design coordinates (CSS pixels), not printer dots or paper sizes.
export const stillAspectPresets = Object.freeze(Object.fromEntries([
  ['16:9', 1920, 1080, '横版封面 16:9'],
  ['3:4', 1080, 1440, '竖版卡片 3:4'],
  ['4:5', 1080, 1350, '信息流 4:5'],
  ['1:1', 1080, 1080, '社媒方图 1:1'],
  ['9:16', 1080, 1920, '手机海报 9:16'],
  ['2:1', 1600, 800, '社交分享卡 2:1'],
  ['16:10', 1920, 1200, '宽屏演示 16:10'],
  ['A4', 1240, 1754, '印刷海报 A4'],
].map(([id, width, height, label]) => [id, Object.freeze({ width, height, label })])));
