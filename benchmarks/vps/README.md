# Linux VPS baseline collector

This is an initial idle collector, not the complete V0 benchmark. Run on an isolated Linux machine with Python 3 and each service installed separately. Use a dedicated port that no other process is listening on. Configure secrets in the environment, never in the label or command arguments. The collector suppresses service output and does not print the command or environment.

```sh
python3 benchmarks/vps/collect.py --label 'OpenDual <commit>' --port 45432 -- node apps/host/src/main.ts > opendual-idle.json
```

The collector starts the foreground command, waits for a loopback TCP connection, then records 300 one-second samples of Linux smaps_rollup PSS/RSS and process CPU ticks for the root and descendants. It terminates the process group on exit. TCP readiness only establishes that something accepted a connection, not application health; check the port is free first and verify application health separately. Record the OS baseline and installed disk size separately. Run at least five times on identical machines, with pinned versions, provider settings and enabled services. Do not publish labels or artifacts containing private information.

For Hermes and OpenMausBot, use their documented foreground server commands and pinned versions with their own free loopback ports; include all service dependencies. This process-tree collector does not include processes outside the launched tree, separate containers, reparented processes, escaped process groups or CPU consumed by processes that already exited. Docker or systemd deployments need additional cgroup-level measurement. Unreadable PIDs mean the sample is incomplete. Do not use incomplete data for a comparative claim. Results do not measure active tasks, inference, full disk, latency, installation, scheduling or CPU peaks; these remain V0 work. Review and retain raw JSON; avoid comparing unequal functionality.

## Docker idle trials

`docker-idle.py` runs the prepared profiles sequentially with 1 CPU and 1 GiB per container. It records three Docker stats samples per trial. Set `BENCH_SETTLE_SECONDS=300`, `BENCH_REPEATS=1` and `BENCH_OUTPUT=docker-idle-settled.json` for the longer pass. Defaults are 15 seconds and three repeats. Use a dedicated Docker engine with enough disk space. The script requires the following prepared images and the stopped container `opendual-bench-hermes-smoke`.

- `opendual-bench-host:73568f6`: Node 24 bookworm, repository at `/work`, dependencies installed with `pnpm install --frozen-lockfile --filter @opendual/host...`.
- `opendual-bench-maus:0.1.212`: Node 24 bookworm with `npm install -g openmausbot@0.1.212`.
- `opendual-bench-hermes:baseline`: official Dockerfile built from Hermes commit `45b4acabd014fb2f57db0a4d14857d809522617e`. Build context was the official main branch at that commit.
- `opendual-bench-hermes-smoke`: the Hermes image running `gateway run`, with `API_SERVER_KEY` set to a unique local test key of at least 16 characters. Its `/opt/data/config.yaml` enables `platforms.api_server` with `enabled: true` and `extra` containing `host: 127.0.0.1` and `port: 8642`. Initialize the container once before measuring restarts. No host ports are published.

Docker memory is the engine's reported container usage, which subtracts some file cache and differs from process PSS. CPU percentages can exceed 100% due to sampling. Readiness includes Docker start and probe overhead. OpenDual and OpenMausBot use TCP readiness, while Hermes uses HTTP `/health`. Hermes retains its initialized state across trials. OpenMausBot runs `serve --lan` inside the isolated container. OpenDual runs the host alone. Hermes runs its supervised gateway with API enabled. These profiles offer different capabilities. Background services on the test engine can affect results. No model calls or connected accounts were used. The short trials do not establish steady state. A single longer pass is still insufficient to establish a general performance advantage. Active workloads, disk accounting and model inference remain unmeasured.

For installation and cleanup commands, see [SETUP.md](SETUP.md).
