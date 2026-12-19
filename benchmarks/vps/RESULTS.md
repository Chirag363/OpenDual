# Docker idle results

The five-minute settling pass produced these container readings. Each row contains one run with three samples. All containers were limited to 1 CPU and 1 GiB RAM on Docker Desktop with WSL2. Other containers were active on the engine.

| Service | Median memory | CPU samples | Readiness including Docker overhead |
|---|---:|---|---:|
| OpenDual host | 60.67 MiB | 0.04%, 0.04%, 0.12% | 3.59 s |
| OpenMausBot 0.1.212 LAN server | 200.8 MiB | 0.15%, 0.16%, 0.26% | 8.09 s |
| Hermes gateway with API | 465.5 MiB | 0.63%, 1.50%, 0.48% | 38.86 s |

The three short passes and the longer pass are saved in `docker-idle-results.json` and `docker-idle-settled.json`. Hermes used an initialized container with persistent data. OpenDual and OpenMausBot used fresh containers for each pass. Hermes’s first initialization installed default plugins and was excluded from restart readiness. OpenDual and OpenMausBot readiness checks establish TCP connectivity only. Hermes uses HTTP health. The short pass included substantial Hermes background CPU activity, which fell during the longer pass.

These results describe the selected service profiles on this machine. Different features, startup behavior and background workloads limit the comparison. They do not establish model inference speed, full installation size, active task memory, VPS minimum requirements or performance on a dedicated VPS. Repeat the settled pass on a dedicated Linux host and compare equivalent tool and model workloads before making broader claims.
