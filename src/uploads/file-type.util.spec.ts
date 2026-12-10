import { detectFileType } from './file-type.util';

describe('detectFileType (magic-byte sniffing)', () => {
  const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(32)]);
  it('detects jpeg/png/pdf/webp', () => {
    expect(detectFileType(pad([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(detectFileType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mime).toBe('image/png');
    expect(detectFileType(Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(32)]))?.mime).toBe('application/pdf');
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
    expect(detectFileType(webp)?.mime).toBe('image/webp');
  });
  it('rejects scripts and executables regardless of claimed type', () => {
    expect(detectFileType(Buffer.from('<script>alert(1)</script>'.padEnd(40)))).toBeNull();
    expect(detectFileType(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(40)]))).toBeNull();
    expect(detectFileType(Buffer.from('tiny'))).toBeNull();
  });
});
