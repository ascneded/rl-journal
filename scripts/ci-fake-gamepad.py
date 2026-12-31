#!/usr/bin/env python3
"""CI (Linux, as root): a pretend Xbox 360 controller, made with the kernel's uinput: the kernel, joydev and the browser
engine see a normal controller.
Usage: ci-fake-gamepad.py <folder>
  Write names ("a", "rb", "down", "stick-up") to <folder>/press: they're held together for 0.12 s, or as many seconds as a
  number among them says ("start 1.2"), and the file is removed. A file <folder>/stop ends it.
"""
import fcntl
import os
import struct
import sys
import time

folder = sys.argv[1]
press_file, stop_file = os.path.join(folder, 'press'), os.path.join(folder, 'stop')
EV_SYN, EV_KEY, EV_ABS = 0, 1, 3
KEYS = {'a': 0x130, 'b': 0x131, 'x': 0x133, 'y': 0x134, 'lb': 0x136, 'rb': 0x137, 'back': 0x13a, 'start': 0x13b, 'guide': 0x13c, 'ls': 0x13d, 'rs': 0x13e}
ABS_X, ABS_Y, ABS_Z, ABS_RX, ABS_RY, ABS_RZ, HAT_X, HAT_Y = 0, 1, 2, 3, 4, 5, 16, 17
MOVES = {'up': (HAT_Y, -1), 'down': (HAT_Y, 1), 'left': (HAT_X, -1), 'right': (HAT_X, 1), 'stick-up': (ABS_Y, -32767), 'stick-down': (ABS_Y, 32767)}


def iow(nr, size):
    return (1 << 30) | (size << 16) | (0x55 << 8) | nr


fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
for bit in (EV_KEY, EV_ABS):
    fcntl.ioctl(fd, iow(100, 4), bit)
for key in KEYS.values():
    fcntl.ioctl(fd, iow(101, 4), key)
low, high = [0] * 64, [0] * 64
for axis in (ABS_X, ABS_Y, ABS_RX, ABS_RY):
    low[axis], high[axis] = -32768, 32767
for axis in (ABS_Z, ABS_RZ):
    high[axis] = 255
for axis in (HAT_X, HAT_Y):
    low[axis], high[axis] = -1, 1
for axis in range(64):
    if high[axis]:
        fcntl.ioctl(fd, iow(103, 4), axis)
os.write(fd, struct.pack('<80sHHHHI', b'Microsoft X-Box 360 pad', 3, 0x045e, 0x028e, 0x0110, 0) + struct.pack('<256i', *high, *low, *([0] * 128)))
fcntl.ioctl(fd, (0x55 << 8) | 1)
print('plugged in', flush=True)


def send(*events):
    for kind, code, value in (*events, (EV_SYN, 0, 0)):
        os.write(fd, struct.pack('<qqHHi', 0, 0, kind, code, value))


end = time.time() + 400
while time.time() < end and not os.path.exists(stop_file):
    if os.path.exists(press_file):
        with open(press_file) as f:
            words = f.read().split()
        os.remove(press_file)
        names = [w for w in words if w in KEYS or w in MOVES]
        seconds = next((float(w) for w in words if w[0].isdigit()), 0.12)
        send(*[(EV_KEY, KEYS[n], 1) if n in KEYS else (EV_ABS, *MOVES[n]) for n in names])
        time.sleep(seconds)
        send(*[(EV_KEY, KEYS[n], 0) if n in KEYS else (EV_ABS, MOVES[n][0], 0) for n in names])
        print('pressed', *names, seconds, flush=True)
    time.sleep(0.01)
fcntl.ioctl(fd, (0x55 << 8) | 2)
