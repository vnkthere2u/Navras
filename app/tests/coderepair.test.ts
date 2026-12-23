// Codes saved by older versions are made real (decoded, drawn again) or dropped; the email's own code picture is never lost.
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { createVaultKey } from '../src/lib/crypto';
import { saveBlob } from '../src/lib/vault';
import { repairCodes } from '../src/lib/coderepair';

async function setup() {
  const { dek } = await createVaultKey('1234');
  const store = new Map<string, Uint8Array>();
  let n = 0;
  const save = async (b: Uint8Array) => { const id = `n${++n}`; await saveBlob(dek, id, b); store.set(id, b); return id; };
  return { dek, save, store };
}

describe('entry codes saved by older versions', () => {
  it('a cut-out that holds a real code is decoded and drawn again', async () => {
    const { dek, save } = await setup();
    await saveBlob(dek, 'old1', new Uint8Array(readFileSync('tests/fixtures/codes/qr_small.jpg')));
    const r = await repairCodes({ qr: { blobId: 'old1', name: 'entry-code-1.png', mime: 'image/png' } }, dek, save);
    expect(r!.codes.map(c => [c.mime, c.text])).toEqual([['image/svg+xml', 'EVT-TEST-0001-SEAT-F97']]);
  });
  it('a cut-out with no real code is dropped (the ticket page shows instead)', async () => {
    const { dek, save } = await setup();
    await saveBlob(dek, 'old2', new Uint8Array(readFileSync('tests/fixtures/codes/no_code.jpg')));
    const r = await repairCodes({ qr: { blobId: 'old2', name: 'entry-code-1.png', mime: 'image/png' }, files: [] }, dek, save);
    expect(r!.codes).toEqual([]);
  });
  it('the email\'s own code picture is kept even when it can\'t be read here, and not checked again', async () => {
    const { dek, save } = await setup();
    await saveBlob(dek, 'mail', new Uint8Array(readFileSync('tests/fixtures/codes/no_code.jpg')));
    const r = await repairCodes({ qr: { blobId: 'mail', name: 'qrcode.png', mime: 'image/png' } }, dek, save);
    expect(r!.codes).toEqual([expect.objectContaining({ blobId: 'mail', checked: true })]);
    expect(await repairCodes({ codes: r!.codes, qr: r!.codes[0] }, dek, save)).toBeUndefined();
  });
  it('codes already drawn again are left alone', async () => {
    const { dek, save } = await setup();
    expect(await repairCodes({ codes: [{ blobId: 'x', name: 'entry-code-1.svg', mime: 'image/svg+xml', text: 'A' }] }, dek, save)).toBeUndefined();
  });
});
