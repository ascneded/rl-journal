// Windows: the extra buttons of the GameSir Tarantula 8K (see padExtra.ts). Windows shows it as an Xbox controller, which
// has no room for them; the USB channel with all its buttons is a HID device of its own, read here through hid.dll.
// Windows needs no permission for that. Only GameSir devices are opened, found by the vendor number in their path.
import type { PadIo } from './padExtra';

/** What CreateFile says when another program keeps the device to itself. */
const ACCESS_DENIED = 5;
const SHARING_VIOLATION = 32;
const IO_PENDING = 997;
const IO_INCOMPLETE = 996;

/** Vendor and product number from a device path: \\?\hid#vid_3537&pid_103d&mi_01&col04#7&…#{…}. Null = not GameSir's. */
export function gamesirProduct(devicePath: string): number | null {
  const m = /[#&_]vid_3537&pid_([0-9a-f]{4})/i.exec(devicePath);
  return m ? parseInt(m[1], 16) : null;
}

/**
 * Is it the channel with the buttons: on a vendor page, with 64-byte reports? Windows makes a device of its own of every
 * group of reports, so what the controller sends and what it's sent can be two of them; then both are used.
 */
export const isButtonChannel = (caps: HidCaps | null) => !!caps && caps.usagePage >= 0xff00 && (caps.input >= 62 || caps.output >= 62);

export interface HidCaps {
  usagePage: number;
  /** Bytes in a report from / to the device, with its number in front. */
  input: number;
  output: number;
  /** What the device calls itself. */
  name?: string;
}

interface Device {
  h: number | bigint;
  /** Bytes in one report. */
  size: number;
  outSize: number;
  /** The read memory as koffi knows it (made once: every new type stays in memory). */
  readType: unknown;
  writeType: unknown;
  readBuf: unknown;
  readOv: unknown;
  reading: boolean;
  /** Reports read but not handed out yet. */
  waiting: Buffer[];
}

/** Several reports can come in with one read. */
const READ_REPORTS = 32;

export function windowsPadIo(): PadIo & { paths(): string[]; caps(path: string): HidCaps | null } {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi');
  const kernel32 = koffi.load('kernel32.dll');
  const hid = koffi.load('hid.dll');
  const cfgmgr = koffi.load('cfgmgr32.dll');
  // (BOOL is an int: as a `bool`, the rest of it would be left to chance.)
  const CreateFileW = kernel32.func('intptr __stdcall CreateFileW(str16 name, uint32 access, uint32 share, void* security, uint32 disposition, uint32 flags, intptr tmpl)');
  const ReadFile = kernel32.func('int __stdcall ReadFile(intptr h, void* buf, uint32 size, void* got, void* ov)');
  const WriteFile = kernel32.func('int __stdcall WriteFile(intptr h, void* buf, uint32 size, void* sent, void* ov)');
  const GetOverlappedResult = kernel32.func('int __stdcall GetOverlappedResult(intptr h, void* ov, _Out_ uint32* count, int wait)');
  const CancelIoEx = kernel32.func('int __stdcall CancelIoEx(intptr h, void* ov)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(intptr h)');
  const GetLastError = kernel32.func('uint32 __stdcall GetLastError()');
  const CreateEventW = kernel32.func('intptr __stdcall CreateEventW(void* security, int manual, int set, void* name)');
  const HidD_GetHidGuid = hid.func('void __stdcall HidD_GetHidGuid(_Out_ uint8* guid)');
  const HidD_GetPreparsedData = hid.func('int __stdcall HidD_GetPreparsedData(intptr h, _Out_ intptr* data)');
  const HidD_FreePreparsedData = hid.func('int __stdcall HidD_FreePreparsedData(intptr data)');
  const HidP_GetCaps = hid.func('int32 __stdcall HidP_GetCaps(intptr data, _Out_ uint16* caps)');
  const HidD_GetProductString = hid.func('int __stdcall HidD_GetProductString(intptr h, _Out_ uint16* text, uint32 size)');
  const ListSize = cfgmgr.func('uint32 __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32* size, uint8* guid, void* device, uint32 flags)');
  const List = cfgmgr.func('uint32 __stdcall CM_Get_Device_Interface_ListW(uint8* guid, void* device, _Out_ uint16* list, uint32 size, uint32 flags)');

  const guid = Buffer.alloc(16);
  HidD_GetHidGuid(guid);
  const failed = (what: string, code: number) => Object.assign(new Error(`${what}: Windows error ${code}`), { code: code === ACCESS_DENIED || code === SHARING_VIOLATION ? 'EACCES' : 'EIO' });

  // Memory for reads and writes that go on after the call: outside of JavaScript, freed once they're over.
  // OVERLAPPED: two pointers, the offset, and at byte 24 the event that's set when it's over.
  const OVERLAPPED = koffi.array('uint8', 32);
  const overlapped = () => {
    const ov = koffi.alloc('uint8', 32);
    koffi.encode(ov, OVERLAPPED, new Array(32).fill(0));
    koffi.encode(ov, 24, 'intptr', CreateEventW(null, 1, 0, null));
    return ov;
  };
  const freeOverlapped = (ov: unknown) => {
    CloseHandle(koffi.decode(ov, 24, 'intptr'));
    koffi.free(ov);
  };
  /** Bytes moved, or null while it's still going on. Throws when it failed. */
  const result = (h: number | bigint, ov: unknown): number | null => {
    const count = [0];
    if (GetOverlappedResult(h, ov, count, 0)) return count[0];
    const code = GetLastError();
    if (code === IO_INCOMPLETE) return null;
    throw failed('controller', code);
  };
  /** Calls `then` once the read or write is over, however it ended. */
  const whenOver = (h: number | bigint, ov: unknown, then: () => void) => {
    const look = () => {
      let over = true;
      try {
        over = result(h, ov) !== null;
      } catch {
        // failed or cancelled: over as well
      }
      if (over) then();
      else setTimeout(look, 10);
    };
    look();
  };

  const devices = new Map<number, Device>();
  let lastId = 0;
  /** The device as Windows describes it, asked once per path while it's plugged in. */
  let known = new Map<string, HidCaps | null>();

  const paths = () => {
    // It can grow between the two calls; then it's just read at the next look.
    const size = [0];
    if (ListSize(size, guid, null, 0) !== 0 || size[0] < 2) return [];
    const list = Buffer.alloc(size[0] * 2);
    if (List(guid, null, list, size[0], 0) !== 0) return [];
    return list.toString('utf16le').split('\0').filter(Boolean);
  };

  const caps = (path: string): HidCaps | null => {
    // Access 0: only asks about the device, so it works while others use it.
    const h = CreateFileW(path, 0, 3, null, 3, 0, 0);
    if (h === -1) return null;
    try {
      const data = [0];
      if (!HidD_GetPreparsedData(h, data)) return null;
      const c = Buffer.alloc(64);
      const ok = HidP_GetCaps(data[0], c) === 0x00110000;
      HidD_FreePreparsedData(data[0]);
      if (!ok) return null;
      const text = Buffer.alloc(252);
      const name = HidD_GetProductString(h, text, text.length) ? text.toString('utf16le').split('\0')[0] : undefined;
      return { usagePage: c.readUInt16LE(2), input: c.readUInt16LE(4), output: c.readUInt16LE(6), name };
    } finally {
      CloseHandle(h);
    }
  };

  const startRead = (d: Device) => {
    if (!ReadFile(d.h, d.readBuf, d.size * READ_REPORTS, null, d.readOv)) {
      const code = GetLastError();
      if (code !== IO_PENDING) throw failed('controller read', code);
    }
    d.reading = true;
  };

  return {
    paths,
    caps,
    find: (pcMode) => {
      // Tests: a named pipe that behaves like the controller.
      const fake = process.env.RLJ_FAKE_PAD;
      if (fake?.startsWith('\\\\.\\pipe\\')) return [{ name: fake, product: 0x103d, pcMode: true }];
      const out = [];
      const now = new Map<string, HidCaps | null>();
      for (const name of paths()) {
        const product = gamesirProduct(name);
        if (product === null) continue;
        const c = known.has(name) ? known.get(name)! : caps(name);
        now.set(name, c);
        const pc = pcMode(product, c?.name);
        if (!pc || isButtonChannel(c)) out.push({ name, product, pcMode: pc });
      }
      known = now;
      return out;
    },
    describe: () => [...known].map(([name, c]) => `${gamesirProduct(name)?.toString(16)}: ${c ? `${c.usagePage.toString(16)} ${c.input}/${c.output}` : '?'}`),
    open: (name) => {
      const GENERIC_READ_WRITE = 0xc0000000;
      const FILE_FLAG_OVERLAPPED = 0x40000000;
      const h = CreateFileW(name, GENERIC_READ_WRITE, 3, null, 3, FILE_FLAG_OVERLAPPED, 0);
      if (h === -1) throw failed('controller open', GetLastError());
      const c = known.get(name);
      // 0: a channel that only goes the other way.
      const size = c ? c.input : 64;
      const outSize = c ? c.output : 64;
      devices.set(++lastId, {
        h,
        size,
        outSize,
        readType: koffi.array('uint8', Math.max(1, size * READ_REPORTS), 'Typed'),
        writeType: koffi.array('uint8', Math.max(1, outSize)),
        readBuf: koffi.alloc('uint8', Math.max(1, size * READ_REPORTS)),
        readOv: overlapped(),
        reading: false,
        waiting: [],
      });
      return lastId;
    },
    read: (id, buffer) => {
      const d = devices.get(id);
      if (!d?.size) return 0;
      if (!d.waiting.length) {
        if (!d.reading) startRead(d);
        const got = result(d.h, d.readOv);
        if (got === null) return 0;
        d.reading = false;
        const bytes = Buffer.from(koffi.decode(d.readBuf, d.readType) as Uint8Array);
        for (let at = 0; at + d.size <= got; at += d.size) d.waiting.push(bytes.subarray(at, at + d.size));
      }
      return d.waiting.shift()?.copy(buffer) ?? 0;
    },
    write: (id, data, done) => {
      const d = devices.get(id);
      if (!d?.outSize) return done();
      const buf = koffi.alloc('uint8', d.outSize);
      const bytes = Buffer.alloc(d.outSize);
      data.copy(bytes);
      koffi.encode(buf, d.writeType, [...bytes]);
      const ov = overlapped();
      const over = () => {
        freeOverlapped(ov);
        koffi.free(buf);
        done();
      };
      if (!WriteFile(d.h, buf, d.outSize, null, ov) && GetLastError() !== IO_PENDING) return over();
      whenOver(d.h, ov, over);
    },
    close: (id) => {
      const d = devices.get(id);
      if (!d) return;
      devices.delete(id);
      const over = () => {
        CloseHandle(d.h);
        freeOverlapped(d.readOv);
        koffi.free(d.readBuf);
      };
      if (!d.reading) return over();
      CancelIoEx(d.h, d.readOv);
      whenOver(d.h, d.readOv, over);
    },
  };
}
