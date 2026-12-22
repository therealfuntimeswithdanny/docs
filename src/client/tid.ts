// `time` keeps several made at once in order, and different.
export function createTid(time = Date.now()) {
  const alphabet = '234567abcdefghijklmnopqrstuvwxyz';
  const timestampMicros = BigInt(time) * 1000n;
  const clockId = BigInt(crypto.getRandomValues(new Uint16Array(1))[0] & 0x03ff);
  let value = (timestampMicros << 10n) | clockId;
  let tid = '';
  for (let index = 0; index < 13; index += 1) {
    tid = alphabet[Number(value & 31n)] + tid;
    value >>= 5n;
  }
  return tid;
}
