// 1.51: the extra buttons of the GameSir Tarantula 8K on Windows, read through hid.dll. A named pipe stands in for the
// controller, so opening, reading, writing and closing go through the real Windows calls.
import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { extraButtons, PadExtraReader } from '../src/main/padExtra';
import { gamesirProduct, isButtonChannel, windowsPadIo } from '../src/main/padExtraWin';
import { PAD_EXTRA, type PadExtraInfo } from '../src/shared/pad';

const report = (b60 = 0, b61 = 0) => {
  const r = Buffer.alloc(64);
  r.set([0x12, 128, 128, 128, 128, 0x0f]);
  r[60] = b60;
  r[61] = b61;
  return r;
};
const until = async (ok: () => boolean, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (ok()) return true;
  return ok();
};

describe('finding it', () => {
  it('goes by the vendor number in the path', () => {
    expect(gamesirProduct('\\\\?\\HID#VID_3537&PID_103D&MI_01&Col04#8&2f0c&0&0003#{4d1e55b2-f16f-11cf-88cb-001111000030}')).toBe(0x103d);
    expect(gamesirProduct('\\\\?\\hid#vid_3537&pid_10ff&ig_00#7&1&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}')).toBe(0x10ff);
    expect(gamesirProduct('\\\\?\\HID#VID_054C&PID_0CE6&MI_03#8&3537&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}')).toBeNull();
  });
  it('only takes the channel with the buttons, not the gamepad, keyboard or mouse next to it', () => {
    expect(isButtonChannel({ usagePage: 0xfff0, input: 64, output: 64 })).toBe(true);
    expect(isButtonChannel({ usagePage: 1, input: 64, output: 64 })).toBe(false);
    expect(isButtonChannel({ usagePage: 0xfff0, input: 37, output: 37 })).toBe(false);
    // Windows can split what it sends and what it's sent into two devices.
    expect(isButtonChannel({ usagePage: 0xfff0, input: 64, output: 0 })).toBe(true);
    expect(isButtonChannel({ usagePage: 0xfff0, input: 0, output: 64 })).toBe(true);
    expect(isButtonChannel(null)).toBe(false);
  });
});

describe.runIf(process.platform === 'win32')('with real Windows calls', () => {
  it('lists the devices of this computer without opening any that are not GameSir’s', () => {
    const io = windowsPadIo();
    expect(Array.isArray(io.paths())).toBe(true);
    for (const f of io.find(() => true)) expect(f.name).toMatch(/vid_3537/i);
  });

  it('says it when the device is gone or taken', () => {
    const io = windowsPadIo();
    expect(() => io.open('\\\\.\\pipe\\rlj-no-such-controller')).toThrow(/error 2/);
  });

  it('reads the buttons, sends only the keep-alive, and lets go of the controller', async () => {
    const name = `\\\\.\\pipe\\rlj-pad-test-${process.pid}`;
    const got: Buffer[] = [];
    let socket: net.Socket | undefined;
    let closed = false;
    const server = net.createServer((s) => {
      socket = s;
      s.on('data', (d) => got.push(d));
      s.on('close', () => (closed = true));
      s.on('error', () => undefined);
    });
    await new Promise<void>((r) => server.listen(name, r));
    const infos: PadExtraInfo[] = [];
    const io = windowsPadIo();
    const reader = new PadExtraReader((i) => infos.push(i), () => undefined, { ...io, find: () => [{ name, product: 0x103d, pcMode: true }] });
    const held = () => infos[infos.length - 1].held;
    try {
      reader.start();
      expect(infos[infos.length - 1].state).toBe('open');
      expect(await until(() => got.length >= 2)).toBe(true);
      const sent = Buffer.concat(got);
      expect(sent.length % 64).toBe(0);
      for (let at = 0; at < sent.length; at += 64) expect(sent.subarray(at, at + 64).equals(Buffer.concat([Buffer.from([0x0f, 0xf2]), Buffer.alloc(62)]))).toBe(true);
      socket!.write(report(0, 0x01));
      expect(await until(() => held().join() === String(PAD_EXTRA.C1))).toBe(true);
      // Many reports in one go: the last one counts from then on.
      socket!.write(Buffer.concat([...Array.from({ length: 50 }, () => report(0x08)), report(0, 0x30)]));
      expect(await until(() => held().join() === [PAD_EXTRA.T1, PAD_EXTRA.T2].join())).toBe(true);
      socket!.write(report());
      expect(await until(() => held().length === 0)).toBe(true);
      reader.stop();
      expect(await until(() => closed)).toBe(true);
    } finally {
      reader.stop();
      server.close();
    }
  });

  it('goes on when the controller is unplugged while it is read', async () => {
    const name = `\\\\.\\pipe\\rlj-pad-gone-${process.pid}`;
    let socket: net.Socket | undefined;
    const server = net.createServer((s) => {
      socket = s;
      s.on('error', () => undefined);
    });
    await new Promise<void>((r) => server.listen(name, r));
    const io = windowsPadIo();
    const id = io.open(name);
    const buf = Buffer.alloc(64);
    expect(io.read(id, buf)).toBe(0);
    await until(() => !!socket);
    socket!.write(report(0x10));
    let size = 0;
    expect(await until(() => (size = io.read(id, buf)) > 0)).toBe(true);
    expect(extraButtons(buf.subarray(0, size))).toEqual([PAD_EXTRA.R4]);
    socket!.destroy();
    let gone = false;
    await until(() => {
      try {
        io.read(id, buf);
      } catch {
        gone = true;
      }
      return gone;
    });
    expect(gone).toBe(true);
    io.close(id);
    expect(io.read(id, buf)).toBe(0);
    server.close();
  });
});
