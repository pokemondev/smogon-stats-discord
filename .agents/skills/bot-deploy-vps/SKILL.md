---
name: bot-deploy-vps
description: Deploys the latest master of smogon-stats-discord to the VPS over SSH (git pull, build, pm2 restart battle-stats). Use ONLY when the user explicitly asks to deploy, update, or restart the bot on the VPS. Requires the local smogon-vps SSH alias and a key loaded in the ssh-agent. Do not use for the monthly data update (use bot-monthly-data-update) and do not run it automatically.
---

# VPS deploy (master)

Runs the bot update on the VPS after changes are merged to `master`.

Remote steps, in order:

1. `cd ~/projects/smogon-stats-discord/`
2. `git pull origin master` (fast-forward only)
3. `npm run build`
4. `pm2 restart battle-stats`

`npm install` is NOT run by this skill. The user runs it manually.

## Rules

- Run every remote command through the local alias `smogon-vps` with `-o BatchMode=yes -o StrictHostKeyChecking=yes`. Never add password prompts, never pass a password or passphrase, and never print key material.
- Never read, print, copy, or summarize `.env`, `.env.prod`, or any other secret file, on either machine.
- Never reset, stash, clean, force-pull, or delete remote files. If a check fails, stop and report.
- Never run `npm run register:commands` or `npm run register:emojis`. Tell the user if slash-command changes need registration.
- Do not restart PM2 unless the build succeeded.
- Do not guess the VPS IP or user. They live only in the local `~/.ssh/config`.

## One-time setup (user runs these in their own PowerShell)

Passwords and passphrases are typed only into the user's terminal, never into chat.

1. Create a dedicated key (choose a passphrase):

   ```powershell
   ssh-keygen -t ed25519 -C "smogon-vps-deploy" -f $HOME\.ssh\smogon_vps_ed25519
   ```

2. Install only the public key on the VPS (the server password is typed once):

   ```powershell
   type $HOME\.ssh\smogon_vps_ed25519.pub | ssh <VPS_USER>@<VPS_HOST> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```

3. On the first connection, compare the host-key fingerprint with the one shown in the VPS provider's console. Type `yes` only if they match.

4. Add this alias to `$HOME\.ssh\config`:

   ```text
   Host smogon-vps
     HostName <VPS_HOST>
     User <VPS_USER>
     IdentityFile ~/.ssh/smogon_vps_ed25519
     IdentitiesOnly yes
   ```

5. Load the key into the Windows OpenSSH agent (the passphrase is typed once per login session):

   ```powershell
   Set-Service ssh-agent -StartupType Automatic
   Start-Service ssh-agent
   ssh-add $HOME\.ssh\smogon_vps_ed25519
   ```

6. Confirm passwordless access:

   ```powershell
   ssh -o BatchMode=yes smogon-vps "echo ok"
   ```

   Use the Windows OpenSSH client (`C:\Windows\System32\OpenSSH\ssh.exe`). Git Bash may use a different agent that cannot see the key.

If step 6 fails, stop and tell the user. Do not fall back to passwords.

## Procedure

Run each phase as a separate `ssh` call so output can be checked between phases.

### Phase 0: connectivity

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "echo ok"
```

Expected output: `ok`. Otherwise stop with the SSH error.

### Phase 1: pre-flight checks

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "cd ~/projects/smogon-stats-discord && git rev-parse --is-inside-work-tree && echo branch=$(git branch --show-current) && echo before=$(git rev-parse HEAD) && git status --porcelain && echo STATUS_DONE"
```

Stop if:

- the branch is not `master`,
- `git status --porcelain` shows any output (tracked changes or untracked non-ignored files),
- the repo path does not exist.

Also confirm the PM2 process before restarting:

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "pm2 describe battle-stats"
```

Stop if the process `battle-stats` does not exist, is not `online`, or its script/cwd is not this repo's `dist/app.js`. Do not fall back to a numeric PM2 id without asking the user first.

Record the `before` commit for the report.

### Phase 2: fast-forward pull

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "cd ~/projects/smogon-stats-discord && git pull --ff-only origin master && echo after=$(git rev-parse HEAD)"
```

If the pull fails (authentication, divergence, or conflict), stop and report it. Do not force anything. Git authentication on the VPS is assumed to work already; if it does not, the user must fix it separately.

### Phase 3: dependency gate

Check whether the pull changed dependency manifests:

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "cd ~/projects/smogon-stats-discord && git diff --name-only <before> <after> -- package.json package-lock.json"
```

If the output is not empty, pause and ask the user to confirm they have already run `npm install` on the VPS. Continue only after an explicit yes. (`package-lock.json` is git-ignored in this repo, so it is normally absent from the diff.)

### Phase 4: build

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "cd ~/projects/smogon-stats-discord && npm run build"
```

Stop on a non-zero exit code. Do not restart PM2. Report that the new code is on disk and the old process is still running.

### Phase 5: restart and verify

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes smogon-vps "pm2 restart battle-stats && sleep 15 && pm2 describe battle-stats"
```

The process must show `online`, with a fresh uptime and no restart loop. Report this as "process online". Do not claim Discord is connected, because PM2 status does not prove that.

## Report

Give the user a short summary:

- `before` and `after` commit hashes (or "already up to date")
- each phase completed, and the first failing phase if any
- whether `package.json` changed and whether the user confirmed `npm install`
- final PM2 status
- a reminder if slash-command definitions changed and `npm run register:commands` must be run manually

If the run stopped partway, say what changed on the VPS (for example, the pull happened but the build failed). Do not claim a rollback.
