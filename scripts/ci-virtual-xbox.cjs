// CI (Windows): a pretend Xbox-type controller, as Windows sees a GameSir Tarantula 8K in PC mode, made with the ViGEmBus
// driver. Used by ci-xbox-check.mjs; also runs by itself: node scripts/ci-virtual-xbox.cjs (prints the slot and ends).
const koffi = require('koffi');

const BUS = [0x22, 0x2b, 0xe4, 0x96, 0xe9, 0xf5, 0xf8, 0x42, 0xb0, 0x43, 0xed, 0x0f, 0x93, 0x2f, 0x01, 0x4f];
const ioctl = (index, access) => ((0x2a << 16) | (access << 14) | ((0x801 + index) << 2)) >>> 0;
const [PLUG_IN, UNPLUG, VERSION, READY, REPORT] = [0, 1, 2, 3, 0x201].map((i) => ioctl(i, 2));
const BUTTONS = { up: 1, down: 2, left: 4, right: 8, start: 0x10, back: 0x20, ls: 0x40, rs: 0x80, lb: 0x100, rb: 0x200, guide: 0x400, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000 };

/** Plugs one in and gives back { set(...names), unplug() }. `set` holds exactly these buttons, once Windows has taken it. */
function plugIn({ vendor = 0x3537, product = 0x103d, serial = 7 } = {}) {
  const kernel32 = koffi.load('kernel32.dll');
  const cfgmgr = koffi.load('cfgmgr32.dll');
  const CreateFileW = kernel32.func('intptr __stdcall CreateFileW(str16 name, uint32 access, uint32 share, void* security, uint32 disposition, uint32 flags, intptr tmpl)');
  const DeviceIoControl = kernel32.func('int __stdcall DeviceIoControl(intptr h, uint32 code, uint8* data, uint32 size, uint8* out, uint32 outSize, _Out_ uint32* got, void* ov)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(intptr h)');
  const GetLastError = kernel32.func('uint32 __stdcall GetLastError()');
  const ListSize = cfgmgr.func('uint32 __stdcall CM_Get_Device_Interface_List_SizeW(_Out_ uint32* size, uint8* guid, void* device, uint32 flags)');
  const List = cfgmgr.func('uint32 __stdcall CM_Get_Device_Interface_ListW(uint8* guid, void* device, _Out_ uint16* list, uint32 size, uint32 flags)');

  const guid = Buffer.from(BUS);
  const size = [0];
  if (ListSize(size, guid, null, 0) !== 0 || size[0] < 2) throw new Error('ViGEmBus is not installed');
  const list = Buffer.alloc(size[0] * 2);
  List(guid, null, list, size[0], 0);
  const bus = CreateFileW(list.toString('utf16le').split('\0')[0], 0xc0000000, 3, null, 3, 0x80, 0);
  if (bus === -1) throw new Error(`ViGEmBus: Windows error ${GetLastError()}`);
  const send = (what, code, data) => {
    if (!DeviceIoControl(bus, code, data, data.length, data, data.length, [0], null)) throw new Error(`${what}: Windows error ${GetLastError()}`);
  };
  const block = (length, ...values) => {
    const b = Buffer.alloc(length);
    [length, ...values].forEach((v, i) => b.writeUInt32LE(v, i * 4));
    return b;
  };
  send('version', VERSION, block(8, 1));
  const target = block(16, serial, 0); // 0 = Xbox 360 controller
  target.writeUInt16LE(vendor, 12);
  target.writeUInt16LE(product, 14);
  send('plug in', PLUG_IN, target);
  try {
    send('ready', READY, block(8, serial));
  } catch {
    // older drivers don't know this one
  }
  return {
    async set(...names) {
      const r = block(20, serial);
      r.writeUInt16LE(names.reduce((all, n) => all | (BUTTONS[n] ?? 0), 0), 8);
      if (names.includes('lt')) r[10] = 255;
      if (names.includes('rt')) r[11] = 255;
      // "Busy" while Windows isn't asking for the next report, like while it still sets the controller up.
      for (const end = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 5))) {
        try {
          return send('report', REPORT, r);
        } catch (e) {
          if (Date.now() > end) throw e;
        }
      }
    },
    unplug() {
      send('unplug', UNPLUG, block(8, serial));
      CloseHandle(bus);
    },
  };
}
module.exports = { plugIn };

if (require.main === module) {
  const pad = plugIn();
  pad.set().then(() => pad.set('b')).then(() => {
    const get = koffi.load('xinput1_4.dll').func('uint32 __stdcall XInputGetState(uint32 slot, _Out_ uint8* state)');
    setTimeout(() => {
      for (let slot = 0; slot < 4; slot++) {
        const state = Buffer.alloc(16);
        console.log('slot', slot, 'result', get(slot, state), 'buttons', state.readUInt16LE(4).toString(16));
      }
      pad.unplug();
    }, 300);
  });
}
