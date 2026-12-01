export function imageMime(bytes) {
  if (bytes.length < 16 || bytes.length > 2 * 1024 * 1024) throw new Error('imagem_invalida');
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    if (bytes.length < 33 || bytes.toString('ascii',12,16) !== 'IHDR' ||
        bytes.readUInt32BE(16) > 2048 || bytes.readUInt32BE(20) > 2048) throw new Error('imagem_invalida');
    return 'image/png';
  }
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP' &&
      bytes.length >= 30 && bytes.toString('ascii',12,16) === 'VP8X' &&
      bytes.readUIntLE(24,3) < 2048 && bytes.readUIntLE(27,3) < 2048) return 'image/webp';
  if (bytes[0] === 255 && bytes[1] === 216) {
    for (let offset = 2; offset + 9 < bytes.length && bytes[offset] === 255;) {
      const kind = bytes[offset+1];
      const length = bytes.readUInt16BE(offset+2);
      if ([192,193,194].includes(kind) && length >= 7) {
        if (bytes.readUInt16BE(offset+5) > 2048 || bytes.readUInt16BE(offset+7) > 2048) break;
        return 'image/jpeg';
      }
      if (length < 2 || kind === 218) break;
      offset += 2 + length;
    }
  }
  throw new Error('imagem_invalida');
}

export function validateAvatar(bytes) {
  if (bytes.length < 32 || bytes.length > 8 * 1024 * 1024 || bytes.toString('ascii',0,4) !== 'glTF' ||
      bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw new Error('modelo_invalido');
  const jsonLength = bytes.readUInt32LE(12);
  if (jsonLength > 512_000 || bytes.readUInt32LE(16) !== 0x4e4f534a || jsonLength + 28 > bytes.length)
    throw new Error('modelo_invalido');
  const binary = 20 + jsonLength;
  if (bytes.readUInt32LE(binary+4) !== 0x004e4942 || binary + 8 + bytes.readUInt32LE(binary) !== bytes.length)
    throw new Error('modelo_invalido');
  const model = JSON.parse(bytes.toString('utf8',20,binary));
  if (model.asset?.version !== '2.0' || !Array.isArray(model.meshes) || !model.meshes.length || model.meshes.length > 24 ||
      !Array.isArray(model.accessors) || model.accessors.length > 256 ||
      model.accessors.some(item => !Number.isInteger(item.count) || item.count < 0 || item.count > 120_000) ||
      model.accessors.reduce((sum,item) => sum+item.count,0) > 600_000 ||
      model.images?.length > 8 || model.nodes?.length > 96 || model.extensionsRequired?.length)
    throw new Error('modelo_invalido');
  const pending = [model];
  while (pending.length) {
    const entry = pending.pop();
    if (!entry || typeof entry !== 'object') continue;
    for (const [key,value] of Object.entries(entry)) {
      if (key.toLowerCase() === 'uri' || key.toLowerCase() === 'url') throw new Error('modelo_invalido');
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  const buffer = bytes.subarray(binary+8);
  for (const image of model.images || []) {
    const entry = model.bufferViews?.[image.bufferView];
    if (!entry || entry.buffer !== 0) throw new Error('modelo_invalido');
    const start = entry.byteOffset || 0;
    if (start+entry.byteLength > buffer.length) throw new Error('modelo_invalido');
    imageMime(buffer.subarray(start,start+entry.byteLength));
  }
  const rig = model.meshes.some(mesh => {
    const target = Array.isArray(mesh.extras?.targetNames) ? mesh.extras.targetNames.indexOf('jawOpen') : -1;
    return target >= 0 && mesh.primitives?.some(primitive => primitive.targets?.[target]?.POSITION !== undefined);
  });
  if (!rig) throw new Error('mandibula_indisponivel');
}
