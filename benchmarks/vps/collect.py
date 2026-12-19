#!/usr/bin/env python3
"""Sample a foreground Linux service and its descendants; outputs JSON to stdout."""
import argparse
import json
import os
import platform
import signal
import shlex
import socket
import subprocess
import sys
import time


def snapshot(root):
    entries = {}
    for entry in os.scandir('/proc'):
        if not entry.name.isdigit():
            continue
        try:
            with open(f'{entry.path}/stat', encoding='ascii') as f:
                stat = f.read().rsplit(')', 1)[1].split()
            entries[int(entry.name)] = (int(stat[1]), int(stat[11]) + int(stat[12]))
        except (OSError, ValueError, IndexError):
            continue
    members = {root}
    while True:
        expanded = members | {pid for pid, (parent, _) in entries.items() if parent in members}
        if expanded == members:
            break
        members = expanded
    pss = rss = ticks = 0
    missing = []
    for pid in members:
        if pid not in entries:
            missing.append(pid)
            continue
        ticks += entries[pid][1]
        try:
            with open(f'/proc/{pid}/smaps_rollup', encoding='ascii') as f:
                values = {line.split(':', 1)[0]: int(line.split()[1]) for line in f if line.startswith(('Pss:', 'Rss:'))}
            pss += values['Pss']
            rss += values['Rss']
        except (OSError, KeyError, ValueError):
            missing.append(pid)
    return {'pss_kib': pss, 'rss_kib': rss, 'cpu_ticks': ticks, 'processes': len(members), 'unreadable_pids': missing}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--label', required=True, help='Product and pinned version; no secrets')
    parser.add_argument('--port', type=int, help='Loopback TCP readiness port')
    parser.add_argument('--ready-command', help='Executable path that exits zero when ready')
    parser.add_argument('--seconds', type=float, default=300, help='Sampling time after readiness')
    parser.add_argument('--interval', type=float, default=1)
    parser.add_argument('--timeout', type=float, default=60)
    parser.add_argument('command', nargs=argparse.REMAINDER, help='Foreground command after --')
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not sys.platform.startswith('linux') or not command or (args.port is None and not args.ready_command) or (args.port is not None and not 1 <= args.port <= 65535) or min(args.seconds, args.interval, args.timeout) <= 0:
        parser.error('Linux, a valid port, positive timings and a foreground command are required')
    try:
        if args.port is None:
            raise OSError()
        with socket.create_connection(('127.0.0.1', args.port), timeout=0.2):
            parser.error('readiness port is already in use')
    except OSError:
        pass
    start = time.monotonic()
    child = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        while True:
            if child.poll() is not None:
                raise RuntimeError(f'service exited before readiness: {child.returncode}')
            try:
                if args.ready_command:
                    if subprocess.run(shlex.split(args.ready_command), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2).returncode == 0:
                        break
                    raise OSError()
                with socket.create_connection(('127.0.0.1', args.port), timeout=0.2):
                    break
            except (OSError, subprocess.TimeoutExpired):
                if time.monotonic() - start >= args.timeout:
                    raise RuntimeError('readiness timeout')
                time.sleep(0.1)
        ready = time.monotonic()
        samples = []
        while time.monotonic() - ready < args.seconds:
            if child.poll() is not None:
                raise RuntimeError(f'service exited during sampling: {child.returncode}')
            sample = snapshot(child.pid)
            sample['elapsed_seconds'] = round(time.monotonic() - ready, 3)
            samples.append(sample)
            time.sleep(min(args.interval, max(0, args.seconds - (time.monotonic() - ready))))
        result = {'label': args.label, 'platform': platform.platform(), 'machine': platform.machine(),
                  'clock_ticks_per_second': os.sysconf('SC_CLK_TCK'), 'readiness_seconds': round(ready - start, 3),
                  'sampling_seconds': args.seconds, 'interval_seconds': args.interval, 'samples': samples}
        print(json.dumps(result, indent=2))
    finally:
        try:
            os.killpg(child.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()


if __name__ == '__main__':
    main()
