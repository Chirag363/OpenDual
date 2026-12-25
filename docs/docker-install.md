# Run OpenDual on a server with Docker

This puts OpenDual on your own Linux server (a VPS or a computer at home), so your bots and automations keep running when your own computer is off. You start it with two commands, then set it up from the desktop app or with one command on the server.

**The image is not published yet.** Until it is, [build it yourself](#build-the-image-yourself) in place of step 1.

You need:

- A Linux server, x86-64 or ARM, with 1 GB of memory or more and 3 GB of free disk space.
- Docker 25 or newer, with Compose. To install it, follow [Docker's own steps](https://docs.docker.com/engine/install/) for your server.
- SSH access to the server, and the OpenDual desktop app on your computer.

## 1. Start it on the server

```sh
curl -fsSLO https://raw.githubusercontent.com/Gatt101/OpenDual/main/deploy/docker/compose.yaml
sudo docker compose up -d
```

Keep `compose.yaml`: the commands below run in the folder it is in. To check that OpenDual is running, use `sudo docker compose ps`. `host` and `phone` should both say `healthy`.

## 2. Set it up from the desktop app

1. Open **Settings → Server**, enter the server's SSH address and choose **Connect**.
2. Setup opens for the server. It asks who you are, what you do, which bots you want and which model to use. For a ChatGPT plan, it shows a code to enter on OpenAI's page.

The app reads the server's access token over SSH with `sudo`. If `sudo` asks for a password on your server, run `sudo cat /var/lib/opendual/host/host-token` there then open **Port and token** in the app and paste the result under **Host token**.

From then on, Settings changes the server while the app is using it: its model, keys, apps, MCP servers, project folder and phones.

### Or choose the model on the server

```sh
sudo docker compose exec host opendual setup
```

It asks one thing: what OpenDual should think with. Choose your ChatGPT plan, an API key, or to decide later. It tries a key and its model before it saves them. You can then [chat in the terminal](#chat-in-a-terminal). When you connect the desktop app, it asks your name and helps you choose your bots.

### Let a script or another agent install it

After step 1, give the answers as options. The key is read from standard input, so it is not part of the command:

```sh
sudo docker compose exec -T host opendual setup --service anthropic --model MODEL < key.txt
```

- With a key, leave out `--model` to see the models you can use.
- For a ChatGPT plan, use `--service codex` without a key or a model. It prints a page and a code for you to enter there, and waits.
- Add `--name "Ana" --time-zone Europe/London` so reminders use your time from the start. Otherwise the desktop app asks.
- `opendual setup --help` lists every service. If a key or model does not work, the command ends with an error and saves neither.

Whatever you give an agent, it can read. Delete `key.txt` afterwards.

## Your phone

Install Tailscale on the server itself (not in Docker) and on your phone, and sign in to the same account on both. Then turn on phone access in the desktop app while it is using the server, and scan the code.

## What is open to the internet

Nothing. OpenDual listens only on the server's own `127.0.0.1` and, once you turn on phone access, on its Tailscale address. The desktop app connects through SSH. You don't need to open ports 45432 or 45433 in a firewall, and you should not put a public proxy in front of them.

OpenDual's services run without root rights and can write only to the folders below. A short start-up step runs as root to hand them those folders. The shell tool is off on a server.

## Where your data is

| Folder on the server | What it holds |
|---|---|
| `/var/lib/opendual` | Chats, memory, settings, keys, the ChatGPT sign-in and paired phones |
| `/srv/opendual` | The project folders your bots work in |

Keys are kept there unencrypted, in files only root and OpenDual can read. OpenDual runs as account number 10001. If you copy a project into `/srv/opendual` yourself, hand it over so your bots can save in it:

```sh
sudo chown -R 10001:10001 /srv/opendual/my-project
```

## Update

Back up first, then:

```sh
sudo docker compose pull
sudo docker compose up -d
```

To stay on one version, put its release tag in a file named `.env` beside `compose.yaml`, for example `OPENDUAL_IMAGE=ghcr.io/gatt101/opendual:v0.1.0`. Betas are only installed this way: an update never moves a server to one.

## Back up and restore

```sh
sudo docker compose stop
sudo sh -c 'umask 077; tar -C / -czf opendual-backup.tar.gz var/lib/opendual srv/opendual'
sudo docker compose up -d
```

The backup contains your keys. Only root can read the file; keep any copy of it private. To restore it, move the current folders aside and unpack it:

```sh
sudo docker compose down
sudo mv /var/lib/opendual /var/lib/opendual.old
sudo mv /srv/opendual /srv/opendual.old
sudo tar -C / -xzf opendual-backup.tar.gz
sudo docker compose up -d
```

If you are going back after an update, also set the older version as above. An older version may not open data that a newer one has changed, so restore the backup you made before updating.

## Chat in a terminal

```sh
sudo docker compose exec host opendual
```

## If something is wrong

- **See what happened:** `sudo docker compose logs`.
- **"Already in use by something else":** one of the folders above holds files that this install did not make, for example from the [install without Docker](vps-install.md). OpenDual changes nothing in that case. Use one kind of install on a server.
- **Remove OpenDual:** `sudo docker compose down --volumes`. Your data stays in the two folders until you delete them.

## Build the image yourself

From a checkout of this repository:

```sh
sudo DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t opendual:local .
cd deploy/docker
echo OPENDUAL_IMAGE=opendual:local > .env
sudo docker compose up -d
```
