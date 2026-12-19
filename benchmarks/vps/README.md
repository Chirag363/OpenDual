# Linux VPS baseline collector

This is an initial idle collector, not the complete V0 benchmark. Run on an isolated Linux machine with Python 3 and each service installed separately. Use a dedicated port that no other process is listening on. Configure secrets in the environment, never in the label or command arguments. The collector suppresses service output and does not print the command or environment.

```sh
python3 benchmarks/vps/collect.py --label 'OpenDual <commit>' --port 45432 -- node apps/host/src/main.ts > opendual-idle.json
```

The collector starts the foreground command, waits for a loopback TCP connection, then records 300 one-second samples of Linux smaps_rollup PSS/RSS and process CPU ticks for the root and descendants. It terminates the process group on exit. TCP readiness only establishes that something accepted a connection, not application health; check the port is free first and verify application health separately. Record the OS baseline and installed disk size separately. Run at least five times on identical machines, with pinned versions, provider settings and enabled services. Do not publish labels or artifacts containing private information.

For Hermes and OpenMausBot, use their documented foreground server commands and pinned versions with their own free loopback ports; include all service dependencies. This process-tree collector does not include processes outside the launched tree, separate containers, reparented processes, escaped process groups or CPU consumed by processes that already exited. Docker or systemd deployments need additional cgroup-level measurement. Unreadable PIDs mean the sample is incomplete. Do not use incomplete data for a comparative claim. Results do not measure active tasks, inference, full disk, latency, installation, scheduling or CPU peaks; these remain V0 work. Review and retain raw JSON; avoid comparing unequal functionality.
