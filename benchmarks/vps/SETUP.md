# Recreate the benchmark installations

These steps require Docker and Git. They create large temporary images. The Hermes build alone used about 9.3 GB of build cache in our run. Use a dedicated Docker engine when possible. Commands below use a Linux shell and run from the OpenDual repository root.

## OpenDual

Use the OpenDual revision being tested. The original measurements used `73568f6`, Node 24 and the frozen lockfile. Export tracked files to a temporary directory so private notes and credentials stay outside the build.

```sh
bench_dir=$(mktemp -d)
git archive 73568f6 | tar -x -C "$bench_dir"
docker run --name opendual-bench-host -v "$bench_dir:/source:ro" node:24-bookworm bash -lc 'cp -a /source /work && cd /work && corepack enable && pnpm install --frozen-lockfile --filter @opendual/host...'
docker commit opendual-bench-host opendual-bench-host:73568f6
docker rm opendual-bench-host
```

## OpenMausBot

```sh
docker run --name opendual-bench-maus node:24-bookworm npm install -g openmausbot@0.1.212
docker commit opendual-bench-maus opendual-bench-maus:0.1.212
docker rm opendual-bench-maus
```

## Hermes Agent

Build the [official Dockerfile](https://github.com/NousResearch/hermes-agent) from the pinned revision. The original build resolved main to `45b4acabd014fb2f57db0a4d14857d809522617e`. Verify the checkout before building. The build downloads many dependencies and may take considerable time.

```sh
git clone https://github.com/NousResearch/hermes-agent.git "$bench_dir/hermes"
git -C "$bench_dir/hermes" checkout --detach 45b4acabd014fb2f57db0a4d14857d809522617e
docker build -t opendual-bench-hermes:baseline "$bench_dir/hermes"
docker run -d --name opendual-bench-hermes-smoke --cpus 1 --memory 1g -e API_SERVER_KEY="$(openssl rand -hex 32)" opendual-bench-hermes:baseline gateway run
```

Wait for initial setup to finish. Configure the isolated container's `/opt/data/config.yaml` with `platforms.api_server.enabled` set to true and `platforms.api_server.extra.host` and `port` set to `127.0.0.1` and `8642`. Preserve existing YAML settings. Restart the container, verify HTTP 200 from `/health` inside the container, then stop it. The benchmark script reuses that container and its initialized data. No ports need to be published.

Run `python3 benchmarks/vps/docker-idle.py` for short trials. Set the environment variables described in [README](README.md) for the five-minute pass. See [results](RESULTS.md) for the measured configuration and limitations.

## Cleanup

After confirming these names belong to your benchmark, remove its stopped container with `docker rm -v opendual-bench-hermes-smoke` and its images with `docker image rm opendual-bench-hermes:baseline opendual-bench-maus:0.1.212`. Remove the OpenDual image separately if desired. Build cache can be shared with other projects. Inspect `docker system df` and `docker buildx du` before removing any cache. The original Hermes build cache was cleared after verifying the engine had no build cache before the benchmark. Docker Desktop may retain allocated virtual disk space until its disk is compacted.
