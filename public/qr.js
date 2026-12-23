/** Standalone QR encoder: ISO/IEC 18004 byte mode, version 5-L, mask 0.
 * Supports up to 106 UTF-8 bytes. No third-party network requests.
 */
function qrMatrix(value) {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 106) throw Error('URL ยาวเกิน 106 ไบต์ กรุณาใช้โดเมนที่สั้นลง');
  const size = 37,
    data = [],
    put = (v, n) => {
      for (let i = n - 1; i >= 0; i--) data.push((v >>> i) & 1);
    };
  put(4, 4);
  put(bytes.length, 8);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, 864 - data.length));
  while (data.length % 8) data.push(0);
  const words = [];
  for (let i = 0; i < data.length; i += 8) words.push(data.slice(i, i + 8).reduce((n, b) => n * 2 + b, 0));
  for (let i = 0; words.length < 108; i++) words.push(i % 2 ? 17 : 236);
  const mul = (x, y) => {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  };
  const generator = Array(26).fill(0);
  generator[25] = 1;
  let root = 1;
  for (let i = 0; i < 26; i++) {
    for (let j = 0; j < 26; j++) {
      generator[j] = mul(generator[j], root);
      if (j < 25) generator[j] ^= generator[j + 1];
    }
    root = mul(root, 2);
  }
  const rem = Array(26).fill(0);
  for (const b of words) {
    const factor = b ^ rem.shift();
    rem.push(0);
    for (let j = 0; j < 26; j++) rem[j] ^= mul(generator[j], factor);
  }
  const stream = [...words, ...rem].flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >>> (7 - i)) & 1));
  const m = Array.from({ length: size }, () => Array(size).fill(null));
  const set = (x, y, b) => {
    if (x >= 0 && x < size && y >= 0 && y < size) m[y][x] = !!b;
  };
  function finder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
  }
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  for (let i = 8; i < size - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (let y = -2; y <= 2; y++)
    for (let x = -2; x <= 2; x++) set(30 + x, 30 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  const fmt = 0x77c4,
    bit = (i) => (fmt >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) {
      const y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      for (let j = 0; j < 2; j++) {
        let x = right - j;
        if (m[y][x] === null) {
          const b = n < stream.length ? stream[n] : 0;
          n++;
          m[y][x] = !!(b ^ ((x + y) % 2 === 0));
        }
      }
    }
  }
  return m;
}
function drawQR(canvas, value) {
  const m = qrMatrix(value),
    scale = 8,
    size = m.length + 8;
  canvas.width = canvas.height = size * scale;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#000';
  m.forEach((r, y) =>
    r.forEach((b, x) => {
      if (b) c.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
    }),
  );
}
