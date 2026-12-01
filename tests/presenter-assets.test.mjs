import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAvatar,imageMime } from '../scripts/presenter-assets.mjs';

function fixture(change = {}) {
  const model = { asset:{version:'2.0'}, meshes:[{ extras:{targetNames:['jawOpen']},primitives:[{targets:[{POSITION:0}]}] }],
    accessors:[{count:3}], ...change };
  const json=Buffer.from(JSON.stringify(model));
  const length=(json.length+3)&~3;
  const data=Buffer.alloc(length+32,0x20);
  data.write('glTF'); data.writeUInt32LE(2,4); data.writeUInt32LE(data.length,8);
  data.writeUInt32LE(length,12); data.writeUInt32LE(0x4e4f534a,16); json.copy(data,20);
  data.writeUInt32LE(4,20+length); data.writeUInt32LE(0x004e4942,24+length);
  return data;
}
test('GLB avatars must be bounded, self-contained and have a jaw morph',() => {
  assert.doesNotThrow(() => validateAvatar(fixture()));
  assert.throws(() => validateAvatar(fixture({ buffers:[{uri:'https://example.test/resource'}] })), /modelo_invalido/);
  assert.throws(() => validateAvatar(fixture({ accessors:[{count:30000000}] })), /modelo_invalido/);
  assert.throws(() => validateAvatar(fixture({ meshes:[{primitives:[]}] })), /mandibula_indisponivel/);
  assert.throws(() => imageMime(Buffer.from('<script>bad()</script>')), /imagem_invalida/);
});
