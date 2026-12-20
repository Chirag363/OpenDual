"""Run sequential Docker idle measurements. Requires the three prepared benchmark images and Hermes container."""
import json
import os
import subprocess
import time
from pathlib import Path


def docker(*args, check=True):
    return subprocess.run(['docker', *args], capture_output=True, text=True, check=check, timeout=240).stdout.strip()


def main():
    results = []
    profiles = [
        ('OpenDual', 'opendual-bench-host:73568f6', 45432, ['--entrypoint', 'bash'], ['-lc', 'cd /work && node apps/host/src/main.ts']),
        ('OpenMausBot', 'opendual-bench-maus:0.1.212', 8799, ['--entrypoint', 'openmausbot'], ['serve', '--lan']),
        ('Hermes', None, 8642, [], []),
    ]
    settle = int(os.environ.get('BENCH_SETTLE_SECONDS', '15'))
    repeats = int(os.environ.get('BENCH_REPEATS', '3'))
    output = os.environ.get('BENCH_OUTPUT', 'docker-idle-results.json')
    for repeat in range(repeats):
        for label, image, port, options, command in profiles:
            name = 'opendual-bench-hermes-smoke' if image is None else f'opendual-bench-run-{label.lower()}'
            created = False
            started = time.monotonic()
            try:
                if image:
                    docker('run', '-d', '--name', name, '--cpus', '1', '--memory', '1g', *options, image, *command)
                    created = True
                else:
                    docker('start', name)
                    created = True
                probe = f"import socket; socket.create_connection(('127.0.0.1',{port}),3).close()"
                if label == 'Hermes':
                    probe = "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8642/health',timeout=5).read()"
                while time.monotonic() - started < 360:
                    test = subprocess.run(['docker', 'exec', name, 'python3', '-c', probe], capture_output=True, timeout=20)
                    if test.returncode == 0:
                        break
                    time.sleep(2)
                else:
                    raise RuntimeError(f'{label} readiness timed out')
                ready = time.monotonic() - started
                time.sleep(settle)
                samples = []
                for _ in range(3):
                    samples.append(json.loads(docker('stats', '--no-stream', '--format', '{{json .}}', name)))
                    time.sleep(2)
                results.append({'profile': label, 'repeat': repeat + 1, 'readiness_seconds': round(ready, 2), 'stats': samples})
            except Exception as exc:
                results.append({'profile': label, 'repeat': repeat + 1, 'error': str(exc)})
            finally:
                if created and image:
                    docker('rm', '-f', name, check=False)
                elif created:
                    docker('stop', '-t', '10', name, check=False)
            Path(__file__).with_name(output).write_text(json.dumps(results, indent=2), encoding='utf8')
            print(label, repeat + 1, results[-1].get('error', 'completed'), flush=True)


if __name__ == '__main__':
    main()
